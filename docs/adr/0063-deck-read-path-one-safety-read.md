# ADR 0063: The deck read path makes one combined safety read (Phase 17 follow-up)

Status: accepted. Built. Owner decision (2026-12-06): the 2-second launch burst target on the beta database plan is **p95 ≤ 800 ms** (see "Target decision").

## Decisions

- **One statement checks a whole page.** `candidateSource.readCheck(viewerId, ids, now)` is a single read of the published views: the viewer is still active, and each card is returned only if the person is an active profile, is not the viewer, passes the college rule (`only_my_college` both ways), has no block either way (`safety.block_pairs_v`), has no active ban (new view `safety.active_bans_v`: `lifted_at IS NULL`, not expired), and has not been seen or swiped (`matching.seen_v`). A card the statement does not return is never shown, even if the card cache holds it. The Redis block set is still checked in parallel (fail closed: if either check throws, nothing is served). A new test serves blocked, banned (and expired-ban), hidden and unmatched people and asserts none comes back.
- **Card data from the card cache only.** No per-card query. The cache lives an hour (was 10 minutes); it is still dropped on every profile change, and the deck build warms the first two pages of cards after it writes the deck.
- **Migration, expand-only:** view `safety.active_bans_v` (user id, expiry), `SELECT` for `vouch_views`.
- **Statistics consumers wait while Postgres is slow (`platform/db-pressure.js`).** The worker probes Postgres with `SELECT 1` every 250 ms. Pressure starts when either of the last two probes took over 40 ms and ends when both took under 15 ms. While under pressure, the consumers that only keep statistics (`discovery` on `deck.served.v1`, `discovery.signals.v1`, `swipe.recorded.v1`: the interaction log and taste counters) wait before they start, at most 5 seconds, then run. Events are delayed, never dropped (a test checks the consumer still processes the event). Metrics: `vouch_consumer_deferral_seconds` (histogram) and `vouch_consumer_deferral_max_seconds` (gauge). The event-loop gauge of `pressure.js` could not be used: it measures the API process, not Postgres.
- **`featuresOf` (taste features, read by the worker for every served card and swipe) is remembered for 5 minutes in the process** (at most 20,000 entries, found ids only). It is statistics, not a safety rule.

## Result (beta plan: API 1 CPU serve role, worker separate, Postgres 0.5 CPU / 1 GB)

Postgres transactions per `GET /v1/deck`: 4.38 before, 3.07 for a student's first call (adds the session and block-list caches), 2.07 for later calls. Steady deck p95 35 ms before, 16 ms after. Launch burst (100 students opening decks within 2 s) p95 421 ms before, 532 ms after (390–770 ms across runs). With Postgres at 2 CPUs the same burst is 31.5 ms. At 0.5 CPU, Postgres is throttled by its CPU quota during the 2 seconds: the transactions the burst causes (the deck reads, the worker's consumer inserts per served page, and the swipes) queue for the quota. Fewer transactions per call did not move the burst because the quota, not the API, is the limit (the API used about 30% of its CPU).

## Result after the deferral (beta plan, two runs)

Launch burst deck p95: 282 ms and 386 ms (532 ms before the deferral; 421 ms before this phase's changes); steady 13–14 ms; swipe p95 steady 11–12 ms (17 ms before the deferral); transactions per deck call 3.07 (first call), 2.1 (later); longest deferral of a statistics consumer 0.5 s; outbox lag 0; no errors. The first run is under 300 ms, the second is not, so the 300 ms target is **not reliably met**.

## Target decision (owner, 2026-12-06)

Because the target is not reliably met, the beta-plan target for the 2-second launch burst is **p95 ≤ 800 ms**; steady state stays under 100 ms. Why: Postgres on the beta plan has 0.5 CPU and is held to its CPU quota when 100 students open their decks within 2 seconds; with 2 CPUs the same burst is 31.5 ms. Guidance: before a planned launch or campus announcement, upgrade Postgres to at least 1–2 CPUs; move to at least 1 CPU / 2 GB permanently before about 20,000 students. The k6 threshold is `LAUNCH_P95_MS` (default 800).

## Consequences

- A bigger database is still the real fix for a launch evening. See the runbook and `docs/infrastructure.md` for sizes.
- Statistics (interaction log, taste counters) can be late by up to the wait plus the queue while Postgres is slow; the learning code reads counters that are statistics anyway.
