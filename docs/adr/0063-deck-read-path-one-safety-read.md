# ADR 0063: The deck read path makes one combined safety read (Phase 17 follow-up)

Status: accepted. Built. The launch-burst latency target is **not met** on the beta database plan; see "Result".

## Decisions

- **One statement checks a whole page.** `candidateSource.readCheck(viewerId, ids, now)` is a single read of the published views: the viewer is still active, and each card is returned only if the person is an active profile, is not the viewer, passes the college rule (`only_my_college` both ways), has no block either way (`safety.block_pairs_v`), has no active ban (new view `safety.active_bans_v`: `lifted_at IS NULL`, not expired), and has not been seen or swiped (`matching.seen_v`). A card the statement does not return is never shown, even if the card cache holds it. The Redis block set is still checked in parallel (fail closed: if either check throws, nothing is served). A new test serves blocked, banned (and expired-ban), hidden and unmatched people and asserts none comes back.
- **Card data from the card cache only.** No per-card query. The cache lives an hour (was 10 minutes); it is still dropped on every profile change, and the deck build warms the first two pages of cards after it writes the deck.
- **Migration, expand-only:** view `safety.active_bans_v` (user id, expiry), `SELECT` for `vouch_views`.
- **`featuresOf` (taste features, read by the worker for every served card and swipe) is remembered for 5 minutes in the process** (at most 20,000 entries, found ids only). It is statistics, not a safety rule.

## Result (beta plan: API 1 CPU serve role, worker separate, Postgres 0.5 CPU / 1 GB)

Postgres transactions per `GET /v1/deck`: 4.38 before, 3.07 for a student's first call (adds the session and block-list caches), 2.07 for later calls. Steady deck p95 35 ms before, 16 ms after. Launch burst (100 students opening decks within 2 s) p95 421 ms before, 532 ms after (390–770 ms across runs). With Postgres at 2 CPUs the same burst is 31.5 ms. At 0.5 CPU, Postgres is throttled by its CPU quota during the 2 seconds: the transactions the burst causes (the deck reads, the worker's consumer inserts per served page, and the swipes) queue for the quota. Fewer transactions per call did not move the burst because the quota, not the API, is the limit (the API used about 30% of its CPU).

## Consequences

- The launch target needs a bigger database than the beta plan. See the runbook and `docs/infrastructure.md` for sizes.
