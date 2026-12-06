# ADR 0065: Radar live positions in Redis GEO, expiry and capacity (Phase 18)

Status: accepted (owner, 2026-12-06, "Approved: start Phase 18" with the changes listed under "Owner changes").

## Context

Live positions must be fast to query, must disappear when a session ends, and must never reach Postgres or logs. Redis here is `noeviction` (Key Value `starter`, 256 MB; alert `vouch_redis_memory_ratio` at 70%), so every key must expire or be swept. Redis GEO members cannot expire one by one.

## Decision

Per campus cluster `c` (`platform.campus_clusters.id`), three kinds of keys:

| Key                | Type                       | Holds                                                                                          | Expires                                      |
| ------------------ | -------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `radar:geo:{c}`    | GEO (a sorted set)         | member = internal user id; position = the **centre of the snapped cell** (never the raw point) | members swept; the key disappears when empty |
| `radar:exp:{c}`    | sorted set                 | member = user id; score = session end (ms)                                                     | members swept with the GEO member            |
| `radar:u:{userId}` | string (JSON, about 120 B) | `{ sessionId, cluster, cell, endsAt, pingedAt, cellsThisHour }`                                | TTL = session length + 60 s                  |

Also short keys with TTLs: `radar:ping:{userId}` (5 min, `SET NX PX`, the ping gate), `radar:cells:{userId}` (1 h, the distinct-cells set), `platform:rl:radar:*` (the existing limiter).

- **Query:** `GEOSEARCH radar:geo:{c} FROMLONLAT <viewer's cell centre> BYRADIUS 1000 m ASC COUNT 300`, then `ZMSCORE radar:exp:{c}` and drop anyone whose score is in the past (so an expired session disappears even before the sweeper runs). Distances and bands are recomputed in our own domain code from the cell centres, so Redis's GEO precision never decides a band.
- **Why the cluster as the shard:** campus clusters hold 1,000 to 20,000 students; a cluster key limits the search to the right city and keeps a key small. Radar is only ever between students of one cluster (the same boundary as the deck).
- **Sweeper:** BullMQ job `radar.sweep` every minute (queue `fast`; the `ROLE=worker` process): `ZRANGEBYSCORE radar:exp:{c} -inf now`, then `ZREM` from both sets, per cluster, in batches of 500. Cost is proportional to the number of expired members, not to the key size.
- **Hide me now / stop / restriction / consent withdrawn / ban / delete:** remove the member from both sets and delete `radar:u:{userId}` at once, in one `MULTI`.
- **Failure behaviour:** if Redis is unavailable, `nearby` returns TEMPORARILY_UNAVAILABLE (fail closed; there is no position data anywhere else to fall back to) and `ping` fails the same way. Nothing is served unchecked.
- **Session length:** default 60 minutes (`RADAR_SESSION_MINUTES`), the user can pick up to `RADAR_SESSION_MAX_MINUTES` (120). Auto-off at expiry; the client shows a countdown.

## Capacity (estimates; measured in Stage 6 with a script like `redis-memory-per-student.js`)

Per active user: GEO member about 170 B, exp member about 170 B, `radar:u` about 250 B, ping, cells and limiter keys about 300 B: **about 0.9 KB**.

| Scenario                                             | Active at once | Radar memory | Share of 256 MB |
| ---------------------------------------------------- | -------------- | ------------ | --------------- |
| Realistic evening peak, 20,000 students, 5% on Radar | 1,000          | about 0.9 MB | 0.4%            |
| Busy, 20%                                            | 4,000          | about 3.6 MB | 1.4%            |
| Worst case, everyone on Radar                        | 20,000         | about 18 MB  | 7%              |

Phase 17 measured 47.8 MB with 20,000 taste summaries and 3,000 decks, so even the worst case stays far below the 70% alert (179 MB). No plan change is needed. Query cost: `GEOSEARCH` is O(N + log M) for N people inside 1 km; with 300 results at most it stays under a millisecond or two of Redis time.

## Consequences

- Positions exist only as cell centres in Redis, for at most the session length plus the sweep interval.
- A new job `radar.sweep` and keys under `radar:*`; the Redis memory gauge already covers them.
- Tests: expiry (the member vanishes from results at the TTL even without the sweeper; the sweeper then removes it), hide-me-now removes at once, Redis down fails closed, every `radar:*` key has a TTL or is a swept set.

## As built (Stage 6)

Status: accepted; where the built code differs from the text above.

- **The ping does not report why a person is hidden.** The text above has the ping answer `hidden_private_zone`. As built, the position and session answers carry only `state: "off" | "visible" | "hidden"`. A person in a private place, a person frozen by the cell caps and a person who is simply not eligible for anything all read `hidden`; the client shows one generic message. A frozen person's **own** view stays `visible` (so they cannot learn that the cap was hit).
- **Extra keys (all with a TTL):** `radar:freeze:{userId}` and `radar:cells:{userId}` (hourly cell cap), the 24-hour cell window key, `radar:wh:{userId}` / `radar:wd:{userId}` (wave attempt budgets, hour and day) and `radar:w:{userId}:{targetId}` (one wave per person per 7 days).
- **Query and sweep** as written. Redis down: `nearby` and the ping fail closed.
- **Measured capacity** (Stage 6, `load/run-radar.sh`, 20,000 students seeded in 20 campus clusters; see `docs/phases/phase-18-radar-completion-report.md` for the full table): Radar memory per active student, p95 for ping, nearby and wave, and the Redis total against the 256 MB plan and the 70% alert (179 MB) are recorded there. The estimate of about 0.9 KB per active student above was checked against that run.
