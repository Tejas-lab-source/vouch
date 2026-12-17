# Redis safety (Phase 27, Stage 5)

`vouch-kv` runs with `maxmemoryPolicy: noeviction` (render.yaml), because BullMQ must never lose a
queued job. The cost: a key written without an expiry stays until code deletes it, and a full
instance makes **every** write fail (queues included). So every cache-like key must expire.

## How the audit was done

1. **Empirical:** the whole API suite (154 files, 1,373 tests) ran with a temporary hook that, at
   the end of each suite, scanned its Redis for keys with no TTL (`TTL = -1`) and recorded their
   shape.
2. **By reading:** every Redis write in `apps/api/src` (module adapters, application files that
   take `redis`, and the platform) was checked for an `EX`/`PX`/`EXPIRE`.
3. **Guard:** `apps/api/test/platform/redis-ttl.test.js` now fails when a Redis write in a module
   adapter or the platform has no TTL nearby (same statement, or the same Lua script) and no
   `redis-ttl: <reason>` comment.

## Fixes

| Key                                          | Before                                                                              | After                                                                                                          |
| -------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `safety:blocked:{userId}` (block cache sets) | No TTL: one set per user ever checked, forever (743 such keys after the test suite) | 7-day TTL, refreshed on every write. Postgres is the source of truth; an expired set reloads on the next read. |
| `clubs:feed:v:{userId}` (feed cache version) | `INCR` then `EXPIRE` as two commands: a crash between them left a key with no TTL   | One `MULTI` (`INCR` + `EXPIRE`)                                                                                |

Everything else already had a TTL.

## Keys that are permanent on purpose

Each is bounded (a handful of keys, or one entry per active user) and is deleted or drained by
code:

| Key                                              | What                                                             | Why no TTL                                                                                                                                              |
| ------------------------------------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `discovery:taste:dirty`                          | Set of users whose taste counters changed                        | Work set of the snapshot job, which pops it                                                                                                             |
| `discovery:taste:off`                            | Set of users who turned personalisation off                      | One small set, rebuilt from Postgres                                                                                                                    |
| `matching:passes:buffer`                         | List of buffered passes                                          | Work queue, drained by the pass flush job                                                                                                               |
| `radar:geo:{clusterId}`, `radar:exp:{clusterId}` | Live Radar positions and session ends per cluster                | One pair per cluster; members are removed when sessions end and by the sweeper                                                                          |
| `radar:clusters`                                 | Clusters that ever held a Radar member                           | Tiny set the sweeper walks                                                                                                                              |
| BullMQ (`bull:*`)                                | Queue metadata, ids, event streams, repeat schedules, job hashes | Library internals. Finished jobs are trimmed by `removeOnComplete: { age: 3600, count: 1000 }` and `removeOnFail: { age: 7 days }` (`platform/jobs.js`) |

`discovery:served:{userId}` showed up without a TTL in the audit only because test helpers write
it directly; the app always sets its 24-hour TTL (`markServed`).

## Separate Redis per use

Three optional env vars, each defaulting to `REDIS_URL` (so one instance works exactly as before):

| Env                | Used for                                                                                                                 | Needs                                                                                                                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `REDIS_QUEUE_URL`  | BullMQ queues, schedules, dead-letter queues (`platform/jobs.js`)                                                        | `noeviction`, persistence. Losing it loses queued jobs.                                                                                                                                                                              |
| `REDIS_CACHE_URL`  | Caches, flags, rate limits, idempotency, sessions/revocation markers, decks, taste counters, Radar live state, OTP codes | Everything here expires or reloads from Postgres. `allkeys-lru` would be safe **except** for the permanent keys above and OTP/rate-limit keys, so keep `noeviction` and size it, or move to `volatile-lru` once every key has a TTL. |
| `REDIS_SOCKET_URL` | Socket.IO adapter pub/sub and server-side socket emits (`platform/ws.js`)                                                | Pub/sub only, almost no memory; latency matters.                                                                                                                                                                                     |

Readiness (`/health/ready`) pings every distinct Redis in use. The `vouch_redis_memory_ratio`
gauge reads the cache Redis.

### Recommended split

- **Now (launch):** one instance (`vouch-kv`, starter, `noeviction`). Nothing to change.
- **When `vouch_redis_memory_ratio` passes 0.6, or queues back up behind cache traffic:** add a
  second Key Value instance for queues and point `REDIS_QUEUE_URL` at it on the API and worker;
  keep caches and sockets on `vouch-kv`. Queue memory is then isolated: a cache spike can no
  longer stop job writes.
- **With several API instances and heavy chat:** a third, small instance for `REDIS_SOCKET_URL`.

The exact render.yaml changes are in [scaling-plan.md](scaling-plan.md). Changing the URLs needs
a restart of every process at once (API and worker), so plan it for a deploy.
