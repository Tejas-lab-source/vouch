# Feature 37 · Background jobs, schedules and the outbox

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Much of Vouch's work happens after the user's request has finished. Examples: sending a push,
building a deck, deleting old data. Modules tell each other what happened with **events**. Each
event is saved in the database first (the **outbox**), then delivered to every module that
listens. Timed work, like "every 5 minutes", runs as **scheduled jobs**.

## 2. Status and flag

**Status: Working.** No flag. Workers run when `ROLE` is `worker` or `all` (default `all`). With
`ROLE=serve` or `api`, the process serves requests only, and a separate `worker` process must run
the jobs (`ROLE_CAPABILITIES` in `apps/api/src/platform/registry.js`).

## 3. What the user sees

Nothing directly. They see the results: a notification arrives, a match appears for both people,
or a deleted account disappears from other people's decks.

Real-life example: when Aarav likes Diya and she has already liked him, matching writes the match
**and** the event `match.created.v1` in one transaction. A moment later, chat
opens a conversation and notifications sends a push.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant M as Module use case
  participant P as Postgres
  participant RL as Relay
  participant Q as BullMQ in Redis
  participant C as Consumer module
  M->>P: one transaction: change plus outbox row
  P-->>RL: NOTIFY platform_outbox
  RL->>P: read unpublished rows FOR UPDATE SKIP LOCKED
  RL->>Q: one job per listening module (evt.chat, evt.notifications)
  RL->>P: mark rows published
  Q->>C: run the job
  C->>P: one transaction: inbox row plus handler changes
  alt job fails
    Q->>Q: retry with backoff, then copy to dlq.queue
  end
```

## 5. Full code flow

**Writing an event:**

1. A use case runs `uow.run(async ({ stores, emit }) => …)` (`apps/api/src/platform/uow.js`).
   `emit(event, payload)` calls `insertOutbox` (`apps/api/src/platform/events/outbox.js`). It
   checks the payload against the event's contract (zod), then inserts it into `platform.outbox`
   **in the same transaction**. So either the change and the event are both saved, or neither is.
   This pattern is called the **transactional outbox**.
2. A trigger (`apps/api/migrations/platform/20261123100400_platform_outbox_notify.sql`) sends a
   Postgres **NOTIFY** on the channel `platform_outbox` (`OUTBOX_CHANNEL`) when a row is added.

**Delivering it:**

3. `createRelay` (`apps/api/src/platform/events/relay.js`) is started by `startWorkers`
   (`apps/api/src/platform/boot.js`). It wakes on NOTIFY, or polls every 2 s when idle
   (`RELAY_IDLE_INTERVAL_MS`) and every 200 ms when busy. It reads up to 200 rows
   (`RELAY_BATCH_SIZE`) with `FOR UPDATE SKIP LOCKED`, so two relays never send the same event.
4. For each event it adds one job per subscribing module, on the queue `evt.{module}`
   (`eventQueueName`) with job id `{module}-{outboxId}` (`eventJobId`). BullMQ refuses a second job
   with the same id, so a retry of the relay cannot create duplicates.
5. The subscriptions come from each manifest's `subscribe` list, collected by `bootModules` in
   `apps/api/src/platform/registry.js`.

**Handling it:**

6. Each consumer is wrapped by `apps/api/src/platform/events/consume.js`. In one transaction, as
   the consumer module's database role, it inserts into `platform.inbox` (consumer and event id)
   and runs the handler. If the row is already there, the event was handled before and is skipped.
   This is **idempotency** (doing it twice has the same effect as once).
7. For `user.deleted.v1` (`DELETION_EVENT`) it also marks the module's erasure as done in
   `platform.deletion_tasks` ([feature 29](29-account-deletion-and-export.md)).
8. A semaphore (`consumerSlots`) limits how many consumer transactions run at once, so the
   database pool never runs out. Statistics-only consumers wait while Postgres is under pressure
   (metric `vouch_consumer_deferral_seconds`).

**Jobs, retries and dead letters:**

9. `createJobs` (`apps/api/src/platform/jobs.js`) wraps BullMQ. `jobs.add(name, payload)` checks
   the payload against `JOBS` in the contracts and picks the queue. Policies (`QUEUE_POLICIES`):

   | Queue            | Attempts | Concurrency |
   | ---------------- | -------- | ----------- |
   | `fast`           | 5        | 10          |
   | `bulk`           | 5        | 2           |
   | `media`          | 3        | 2           |
   | `external`       | 8        | 5           |
   | `evt.*` (events) | 8        | 5           |

10. A failed job is retried after `backoffDelay`: a random wait between 0 and
    `min(max, base × 2^n)` (exponential backoff with jitter, so retries do not all hit at once).
11. When all attempts fail, a copy goes to the **dead-letter queue** `dlq.{queue}`. Operators list
    and replay these with `apps/api/scripts/dlq.js` (`node scripts/dlq.js list` and
    `node scripts/dlq.js replay --queue evt.chat`).

**Schedules:**

12. Each manifest's `schedules` list (id, cron, job) is registered with `jobs.schedule` in
    `startWorkers`. BullMQ runs each occurrence once across all workers. Times are UTC. The full
    list is in [00-feature-list.md](../00-feature-list.md) section E.
13. The platform adds `platform.retention-tick` at `17 3 * * *` (`RETENTION_CRON`). It runs
    `purgeEvents` (`apps/api/src/platform/events/retention.js`) for the outbox (7 days after
    publishing), the inbox (30 days, or 7 days for the high-volume consumer `discovery`) and
    finished deletion tasks (90 days).
14. It also adds `platform.consistency-check` at `37 4 * * *` (`CONSISTENCY_CRON` in
    `apps/api/src/platform/jobs/consistency.js`). It checks that no table still holds data of a
    user whose deletion was processed, after a settle time of 15 minutes.

## 6. Data flow with fake examples

Outbox row:

```json
{
  "id": 48213,
  "name": "match.created.v1",
  "version": 1,
  "payload": {
    "matchId": "m-2…",
    "userLow": "u-a…",
    "userHigh": "u-d…",
    "firstLikerId": "u-d…",
    "createdAt": "2027-01-04T10:00:00.000Z",
    "source": "deck"
  },
  "trace_id": "4bf92f35…"
}
```

Jobs added, one per subscriber: `evt.chat` with id `chat-48213`, `evt.notifications` with id
`notifications-48213`, and the same for `discovery`, `profiles` and `search`. Inbox rows after
success: `(chat, 48213)`, `(notifications, 48213)` and so on. The relay then sets `published_at`.

## 7. Tables and Redis keys

`platform.outbox`, `platform.inbox` and `platform.deletion_tasks`. Redis holds the BullMQ queues:
`fast`, `bulk`, `media`, `external`, `evt.{module}` and `dlq.{queue}`.

## 8. External services

None directly. Jobs on the `external` queue call outside services (Expo push, Resend and others).

## 9. Security checks and limits

- Payloads are checked against contracts before they are saved and again before they are handled.
- Each consumer runs as its own module's database role, so it can only touch its own tables.
- No event is lost: it is saved with the change, and retried until it succeeds or reaches the
  dead-letter queue.
- No event is handled twice: the job id and the inbox row both guard against it.
- Logs never hold personal data. They hold ids and the trace id.

## 10. What can go wrong

| Problem                   | What happens                                                     |
| ------------------------- | ---------------------------------------------------------------- |
| Redis down                | Events wait safely in the outbox, and the relay sends them later |
| Handler throws            | Retried with backoff, then copied to `dlq.{queue}`               |
| NOTIFY lost (reconnect)   | The 2 s poll picks the event up                                  |
| No worker process running | Nothing is delivered until one starts (check `ROLE`)             |
| Postgres busy             | Statistics consumers wait, nothing is dropped                    |

## 11. Tests that cover it

- `apps/api/test/platform/events.test.js` (outbox, relay, inbox, retention).
- `apps/api/test/platform/jobs.test.js` (policies, backoff, dead letters, schedules).
- `apps/api/test/platform/registry.test.js` and `apps/api/test/platform/boot.test.js`.
- `apps/api/test/platform/example-e2e.test.js` (an event from start to end).

## 12. Summary

1. Modules save events in `platform.outbox` in the same transaction as their change.
2. The relay sends each event to every listening module's queue, once.
3. Consumers record each event in `platform.inbox`, so repeats are skipped.
4. Failed jobs are retried with backoff, then kept in a dead-letter queue.
5. Cron schedules run timed jobs, and the platform cleans up old events daily.
