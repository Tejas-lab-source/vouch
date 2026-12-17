# Scaling plan

Phase 27, Stage 6. What to change on Render, in which order, and when. **Nothing here is
applied yet**: `render.yaml` keeps its launch plans and instance counts (one `vouch-api`, one
`vouch-worker`, one `vouch-kv`, `vouch-db` Basic-1gb). Each step is a reviewed `render.yaml`
change the owner merges.

## Is the code ready for more than one API instance?

Yes. Checked in Phase 27 and covered by
`apps/api/test/modules/phase27/multi-instance.integration.test.js`, which runs an `all` runtime,
a second `serve` runtime and a second `worker` on one Postgres and one Redis:

| Concern                                     | How it works                                                                                                                                                                                                                                                                                                                                                                                 | Proof                                                                                        |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Socket events to a user on another instance | Socket.IO Redis adapter (`platform/ws.js`); server-side emits go through the same Redis                                                                                                                                                                                                                                                                                                      | Message sent on instance 1 reaches the recipient and the sender's other device on instance 2 |
| Sticky sessions                             | Not needed: server and clients use the WebSocket transport only (no long-polling)                                                                                                                                                                                                                                                                                                            | Same test (sockets on two instances)                                                         |
| Per-user state in memory                    | None that matters. Sessions, revocation, rate limits, idempotency, presence, decks, flags and Radar state live in Redis or Postgres. In-process caches are short and safe to be stale: public ids (never change), game prompt pools (15 s), Gossip names (`GOSSIP_NAMES_CACHE_SECONDS`, 300 s) and feeds (30 s), blocklist (re-checked by version on every use), JWT public keys (by key id) | Code review (Stage 6 notes below)                                                            |
| Scheduled jobs run once                     | BullMQ job schedulers (`upsertJobScheduler` with fixed ids): every worker registers the same ids, Redis keeps one; each run is one job taken by one worker                                                                                                                                                                                                                                   | Two worker runtimes → each scheduler id appears once                                         |
| Events handled once                         | Outbox relay takes rows `FOR UPDATE SKIP LOCKED`; job ids `<consumer>-<eventId>` are de-duplicated by BullMQ                                                                                                                                                                                                                                                                                 | With two relays and two consumer sets, a flag change is broadcast once and audited once      |
| Cache invalidation across instances         | Shared caches are in Redis (one copy): flags (deleted on save), block cache, feed versions, profile cards, deck versions                                                                                                                                                                                                                                                                     | Flag saved on instance 1 is visible on instance 2 at once                                    |
| Graceful shutdown                           | SIGTERM → stop accepting sockets, disconnect existing ones spread over the drain window, close HTTP (in-flight requests finish), stop the relay, close workers (running jobs finish), close pools. `SHUTDOWN_DRAIN_MS` default 25 s inside Render's 30 s                                                                                                                                     | `boot.test.js` (SIGTERM drains, exit 0), chat drain test                                     |
| Client reconnect                            | `packages/realtime`: built-in reconnect 1 s → 30 s with 50 % jitter; after a server-side disconnect (a deploy) its own jittered 0.5 s → 30 s backoff; missed messages are synced by cursor, each delivered once                                                                                                                                                                              | `packages/realtime/test/realtime.test.js`                                                    |

Things that scale **per instance**, not globally, and are fine that way: the worker's consumer
concurrency (`consumerSlots`) and database-pressure gate, the Postgres pool
(`DATABASE_POOL_MAX` per process — see the connection math below), per-socket limits.

## Steps, in order

Each step has a trigger. Watch the Grafana dashboards (`infra/grafana`), not the user count;
the user counts are rough estimates from the Phase 14/17 load tests (k6, 20,000 students).

| #   | Step                                      | Trigger (any)                                                                                                              | Rough size                                |
| --- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| 1   | Second API instance                       | API CPU > 70 % for 15 min at peak; p95 > 400 ms; > ~4,000 open sockets per instance; or to avoid a single point of failure | ~5,000 daily active students              |
| 2   | Split Redis: queues on their own instance | `vouch_redis_memory_ratio` > 0.6; queue wait grows while cache traffic is high                                             | ~10,000 DAU, or earlier on Starter memory |
| 3   | Larger Postgres plan                      | DB CPU > 70 % at peak; `db-pressure` gate active for long stretches; connections near the limit                            | ~10,000 DAU                               |
| 4   | Read replica for deck candidates          | Primary CPU still high after step 3 with deck builds the top queries                                                       | ~20,000 DAU                               |
| 5   | Socket Redis and a second worker          | Many API instances and heavy chat; worker CPU > 70 % or queue lag                                                          | beyond ~20,000 DAU                        |

The worker is already separate (`vouch-worker`, ADR 0058), so it needs no step of its own until
step 5.

### Step 1: two API instances

```yaml
  - type: web
    name: vouch-api
    plan: standard
-   numInstances: 1
+   numInstances: 2
```

Render balances HTTP and WebSocket connections across instances. A deploy replaces instances
one at a time; each drains its sockets, and clients reconnect to the other.

Connection math (Postgres, see `docs/ops/database.md`): each API process opens up to
`DATABASE_POOL_MAX` (default 10) connections, plus the worker's pool, plus one LISTEN
connection per relay. Two API instances + one worker ≈ 10 + 10 + 10 + 1 = 31 steady, about
double during a deploy. Fits Basic-1gb's limit with room; confirm with `SHOW max_connections`.

### Step 2: queue Redis

```yaml
+ - type: keyvalue
+   name: vouch-kv-queue
+   region: singapore
+   plan: starter
+   maxmemoryPolicy: noeviction # BullMQ needs every key kept
+   ipAllowList: []
```

Add to **both** `vouch-api` and `vouch-worker` `envVars`:

```yaml
+     - key: REDIS_QUEUE_URL
+       fromService: { type: keyvalue, name: vouch-kv-queue, property: connectionString }
```

`REDIS_URL` stays on `vouch-kv` (caches, sockets). Deploy API and worker together: a process
on the old queue Redis would not see jobs on the new one. Drain first: let `bull:*:wait`
empty (or accept that delayed jobs on the old instance run late — they stay there until a
process with the old URL runs). Details: `docs/ops/redis.md`, ADR 0129.

### Step 3: larger Postgres

```yaml
  - name: vouch-db
-   plan: basic-1gb # 0.5 CPU, 1 GB (ADR 0028)
+   plan: basic-4gb # 2 CPU, 4 GB
```

Render upgrades in place with a short restart; do it in a quiet hour. `max_connections` grows
with the plan, so `DATABASE_POOL_MAX` can rise to 15–20 if pool waits show.

### Step 4: read replica

```yaml
  - name: vouch-db
    plan: basic-4gb
+   readReplicas:
+     - name: vouch-db-replica
```

Add to `vouch-api` and `vouch-worker`:

```yaml
+     - key: DATABASE_REPLICA_URL
+       fromDatabase: { name: vouch-db-replica, property: connectionString }
```

(If the Blueprint cannot reference the replica's connection string, set `DATABASE_REPLICA_URL`
by hand in the dashboard with `sync: false`.)

**Which reads use it** — only `db.read(..., { replica: true })` calls, all in discovery's
candidate source (`modules/discovery/adapters/pg/candidate-source.js`):

- the deck candidate pool (cluster members, with seen and block filters),
- pending-like counts (congestion control),
- candidate features for ranking,
- the cold-deck pool,
- "already swiped" checks while building.

Everything that decides what a student may see right now stays on the primary: the serve-time
re-check (`readCheck`) and `eligibleAmong` (blocks, bans, status, preferences) run on the
primary, so replica lag can only make a deck slightly less fresh, never show someone blocked or
banned. Writes and all other reads stay on the primary.

### Step 5: socket Redis, second worker

```yaml
+ - type: keyvalue
+   name: vouch-kv-socket
+   plan: starter
+   maxmemoryPolicy: noeviction
+   ipAllowList: []
```

`REDIS_SOCKET_URL` from `vouch-kv-socket` on `vouch-api` and `vouch-worker` (the worker emits to
sockets). And `vouch-worker` `numInstances: 2` — safe: schedulers and events run once (above).

## Cost notes

Render list prices in USD a month, as used in `docs/infrastructure.md`; check
render.com/pricing before changing a plan.

| Setup          | Services                                                                                        | About   |
| -------------- | ----------------------------------------------------------------------------------------------- | ------- |
| Launch (today) | API Standard $25, worker Standard $25, Postgres Basic-1gb $19, Key Value Starter $10, crons ~$2 | **$81** |
| Step 1         | + second API instance $25                                                                       | $106    |
| Step 2         | + queue Key Value Starter $10                                                                   | $116    |
| Step 3         | Postgres Basic-1gb → Basic-4gb (+$56)                                                           | ~$172   |
| Step 4         | + replica, billed like the primary's plan (~$75)                                                | ~$247   |
| Step 5         | + socket Key Value $10, + worker $25                                                            | ~$282   |

Staging (~$13) is not included. Moving `vouch-kv` from Starter to Standard (more memory) is an
alternative to step 2 when memory, not isolation, is the problem.

## Stage 6 notes (code review)

- No module keeps per-user state in process memory across requests. The Maps found are
  per-request, per-build (prefetch maps cleared per build or day), bounded TTL caches of shared
  data, or test doubles (`face/dev.js`).
- No `setInterval` in the API; timers are per socket (token expiry) or per relay loop.
- Advisory locks are transaction-level (`platform/locks.js`), so they serialise across
  instances.
- Known staleness (same with one instance): Gossip college names up to 5 minutes after an admin
  edits them; game prompts up to 15 s after retirement.
