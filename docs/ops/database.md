# Database safety (Phase 27, Stage 4)

## Timeouts on every module transaction

Every module transaction (`platform/db.js`) starts with:

| Setting                               | Value | Env                                              | Why                                                                                                                                                                                                                                                          |
| ------------------------------------- | ----- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `statement_timeout`                   | 5 s   | (code, `DEFAULT_STATEMENT_TIMEOUT_MS`)           | One slow statement cannot hold a connection.                                                                                                                                                                                                                 |
| `idle_in_transaction_session_timeout` | 30 s  | `DATABASE_IDLE_IN_TX_TIMEOUT_MS` (1 s to 10 min) | **New.** A transaction left open with nothing running (code that awaits a slow call between queries, or a crashed handler) is ended by Postgres, which releases its row locks and its pooled connection. The pool replaces the connection on the next query. |

Both are `SET LOCAL`, so they apply behind a transaction pooler and end with the transaction.
Tested in `apps/api/test/platform/db-kernel.test.js` (setting applied; an idle transaction is
ended; the pool recovers).

## Connection math for the Render plans

Each process has one postgres.js pool of `DATABASE_POOL_MAX` (default 10) connections, opened on
demand and closed after 20 s idle, plus one dedicated `LISTEN` connection where the outbox relay
runs. Render Postgres keeps 3 connections for superusers.

| Process (render.yaml)                               | Instances     | Pool   | LISTEN | Max connections |
| --------------------------------------------------- | ------------- | ------ | ------ | --------------- |
| `vouch-api` (`ROLE=serve`)                          | 1             | 10     | 1      | 11              |
| `vouch-worker` (`ROLE=worker`)                      | 1             | 10     | 1      | 11              |
| pre-deploy migrations                               | 1 per deploy  | 1      | —      | 1               |
| `vouch-backup` (cron, `pg_dump`)                    | while running | 1 to 2 | —      | 2               |
| `vouch-recs-trainer` (cron, psycopg)                | while running | 1      | —      | 1               |
| admin scripts (`admin-create`, one-off)             | rare          | 1      | —      | 1               |
| **Steady state**                                    |               |        |        | **≈ 27**        |
| **During a deploy** (old and new instances overlap) |               |        |        | **≈ 50**        |

`vouch-db` is `basic-1gb`. Render does not publish one fixed number for every plan; plans of
this size allow about 100 connections (`SHOW max_connections;` on the database confirms it, an
owner action below). At about 100 there is room for the scaling plan's second API instance
(+11 steady, +22 during a deploy: ≈ 38 / ≈ 72) without changing `DATABASE_POOL_MAX`.

**Defaults are unchanged** (10 per process). Raise `DATABASE_POOL_MAX` only together with a plan
that allows more connections, and keep `instances × (pool + 1) × 2 + 10` under
`max_connections − 3`. Staging (`vouch-db-staging`, `basic-256mb`) runs one `ROLE=all` process:
≈ 12 steady, ≈ 24 during a deploy.

If connections ever run short (`remaining connection slots are reserved` in the logs), lower
`DATABASE_POOL_MAX` on the worker first: its queues have a fixed concurrency (fast 10, bulk 2,
media 2, external 5, events 5) and wait for a connection rather than fail.

## Hot queries against indexes

Measured on Postgres 17 with all migrations and synthetic data: 20,000 users and profiles (one
cluster, `node scripts/seed.js` with `SEED_USERS=20000`), 400 clubs with 60,000 posts, 100,000
gossip posts, 20,000 swipes, 20,000 matches and conversations with 400,000 messages.
`EXPLAIN (ANALYZE)`, warm cache.

| Query (file)                                                                                                     | Plan                                                                                           | Time                 | Verdict                                                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deck candidates (`discovery/adapters/pg/candidate-source.js` `candidates`)                                       | Seq scan of profiles (13k rows in one cluster), index lookups for users, swipes (pkey), blocks | 73 ms                | OK. With most profiles in one cluster a scan is the cheapest plan; `profiles_candidates (cluster_id, gender, last_active_at)` is used once clusters split. The deck is built in the worker and cached (ADR 0063), not per request. |
| `readCheck` / `eligibleAmong` (same file)                                                                        | Index scan on `profiles_pkey` for the ids, swipe and ban lookups by index                      | < 2 ms               | OK                                                                                                                                                                                                                                 |
| Feed v1 updates (`clubs/adapters/pg/stores.js` `updates`)                                                        | **Before:** parallel seq scan of all posts + sort                                              | **42 ms → 0.3 ms**   | **Fixed:** new index `clubs.posts_published_feed`                                                                                                                                                                                  |
| Feed v1 events (`events`)                                                                                        | Bitmap scan on `posts_events_college`                                                          | 14 ms                | OK (upcoming events only)                                                                                                                                                                                                          |
| Feed v2 candidates (`candidates`)                                                                                | **Before:** parallel seq scan + sort of 300                                                    | **28 ms → 1.0 ms**   | **Fixed:** same index                                                                                                                                                                                                              |
| Gossip feed (`gossip` `posts_feed`)                                                                              | Index-only scan                                                                                | 0.06 ms              | OK                                                                                                                                                                                                                                 |
| Chat conversation list (`chat/adapters/pg/stores.js`)                                                            | Bitmap OR on `conversations_user_low` / `_user_high`                                           | 0.5 ms               | OK                                                                                                                                                                                                                                 |
| Chat message page                                                                                                | Backward index scan on the messages pkey                                                       | 0.3 ms               | OK                                                                                                                                                                                                                                 |
| Matches list / likes in                                                                                          | Bitmap OR on `matches_user_*`; `swipes_likes_in`                                               | < 1 ms               | OK                                                                                                                                                                                                                                 |
| Chat-games nudge sweep (`chat/adapters/pg/game-stores.js` `gameNudges.candidates`, hourly job `chat.gameNudges`) | **Before:** seq scan of every conversation, last message looked up per row                     | **667 ms → 2.7 ms**  | **Fixed:** new index `chat.conversations_open_created`. Before the fix it would have passed the 5 s statement timeout near 150,000 conversations.                                                                                  |
| Search (`search` module)                                                                                         | GIN trigram `profiles_search_name_trgm`                                                        | (Phase 21 load test) | OK, unchanged                                                                                                                                                                                                                      |
| Radar nearby                                                                                                     | Redis GEO; Postgres only for settings/zones by primary key                                     | —                    | OK                                                                                                                                                                                                                                 |
| Events listing (`events` module)                                                                                 | `events_listing` / `events_college_campus` partial indexes                                     | —                    | OK by index review; not re-measured at volume                                                                                                                                                                                      |

### New indexes (expand-only)

| Migration                                                   | Index                                                                                                                                      |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `clubs/20261231200000_clubs_posts_published_feed_index`     | `clubs.posts (published_at DESC, id DESC) WHERE status = 'published' AND disabled_at IS NULL AND hidden_at IS NULL AND deleted_at IS NULL` |
| `chat/20261231200100_chat_conversations_open_created_index` | `chat.conversations (created_at) WHERE closed_at IS NULL`                                                                                  |

The migration runner applies every pending file in **one transaction** (`singleTransaction: true`
in `migrations/run.js`), so `CREATE INDEX CONCURRENTLY` cannot run inside a migration. The files
use `CREATE INDEX IF NOT EXISTS`, which briefly blocks writes to the table while it builds (well
under a second at today's sizes). On a large production table, build it first without blocking,
then deploy (the migration is then a no-op):

```sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS posts_published_feed ON clubs.posts (published_at DESC, id DESC)
  WHERE status = 'published' AND disabled_at IS NULL AND hidden_at IS NULL AND deleted_at IS NULL;
CREATE INDEX CONCURRENTLY IF NOT EXISTS conversations_open_created ON chat.conversations (created_at)
  WHERE closed_at IS NULL;
```

## Chat retention

Nothing about existing retention changed: messages of a conversation **closed** more than 30
days ago are deleted nightly (`chat.retentionTick`, existing behaviour).

New: `CHAT_RETENTION_DAYS` (30 to 3650, **unset by default**). Unset, the job deletes nothing
else, so messages of open conversations are kept forever, as today. Set, the same nightly job
also deletes messages older than that many days in any conversation, 5,000 per statement,
**except** conversations where either person is under a legal hold (`identity.held_users_v`).
Tested in `apps/api/test/modules/chat/retention-days.integration.test.js`.

**For the owner and lawyer:** choose whether to set a period, and how long, against the privacy
notice and the IT Rules / DPDP retention duties; then add it to the notice before setting it in
production. Note that the existing 30-day purge of closed conversations does not check legal
holds (unchanged here); the lawyer should confirm that lawful-request exports are taken before
that window.

## Owner actions

1. Run `SHOW max_connections;` on `vouch-db` and record it in this file.
2. Decide `CHAT_RETENTION_DAYS` with the lawyer (leave unset until then).
3. For a large production database, pre-create the two indexes `CONCURRENTLY` before deploying.
