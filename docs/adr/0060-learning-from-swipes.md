# ADR 0060: Learning from swipes (Phase 17, R4)

Status: accepted (decided without the owner under the Phase 17 run rules). The learning scorers are built and **off** (`recs.learning`, default off everywhere) until the gate in the recommendations runbook.

## Decisions

- **Features** (namespaced, `domain/taste.js`): `i:<interest id>`, `lf:<lookingFor>`, `ls:<field>:<value>` for drinking, smoking and workout, `dg:<diet group>` (ADR 0052) and `c:<course id>`. Never a language, home state, college, gender, age, hidden or matching-only field; `prefer_not` is not a feature.
- **Counters** live in one Redis hash per student (`discovery:taste:<uid>`): `<feature>|s` (shown) and `<feature>|l` (liked, in hundredths so a down-weighted like can be a fraction). `_` holds the totals, `#` the number of swipes. One Lua command per event (`tasteUpdate`) does the whole update; there is no read-modify-write from Node.
- **Updated by the discovery consumers** that already write the interaction log: `deck.served.v1` → shown, `swipe.recorded.v1` → liked or pass. Counter work runs after the log write and **never throws** (a failure is logged and counted as `vouch_taste_errors_total`): counters are statistics and a retry would double count. `recs.tracking` off stops counting too.
- **Selectivity weighting**: the swiper's like rate over their last 100 swipes (a Redis list) above `RECS_SELECTIVITY_THRESHOLD` (0.8) makes their likes count `(1 − rate) / (1 − threshold)` of a like; under 20 swipes a like counts in full. Passes and impressions are not weighted.
- **Durability**: a job every 5 minutes (`discovery.tasteSnapshot`) takes the students marked dirty (`SPOP`), writes changed counters to `discovery.taste_counts` (primary key only, `fillfactor 70`, `IS DISTINCT FROM` guard: HOT updates) and the compact summary (top 32 weights, about 200 bytes) to `discovery.taste_summary` and Redis. A missing Redis hash is **reloaded from Postgres** on the next event, atomically and only if it is still missing. Redis keys expire after `RECS_TASTE_TTL_DAYS` (60) of inactivity and reload on demand. The platform already alerts at 70% Redis memory (`vouch_redis_memory_ratio`).
- **Scorers**: `taste(f) = (likes_f + 1) / (shown_f + 2) − overall rate`; `P(viewer likes) = clamp(overall + mean taste of the candidate's features)`; reciprocity applies the candidate's own compact summary to the viewer's features; **relevance = √(P(viewer likes) × P(candidate likes back))** replaces the profile scorers for a candidate only when both have at least `RECS_MIN_SWIPES` (30) swipes, with weight `DISCOVERY_WEIGHT_RELEVANCE` (0.65, the sum of the profile weights). Otherwise R3 applies. The probabilities are never stored in a response, reason or log line above debug.
- **Controls** (`PUT /v1/me/personalisation`, `POST /v1/me/recommendations/reset`, Settings → Privacy on web and mobile): off stops counter updates for that student at once (Redis set `discovery:taste:off`, rebuilt from Postgres `discovery.taste_settings` by every snapshot, so a Redis loss cannot turn learning back on) and removes them from other people's reciprocity; reset deletes Redis and Postgres counters and summary and rebuilds the deck.
- **Flag**: `recs.learning`, default off, percentage rollout by user (for the A/B test). It also needs `recs.tracking` and `recs.ranking.v1` on. Every failure in loading summaries skips the scorer (fail open to R3).
- **Export and deletion**: the data export carries the taste summary in plain words (names of interests and so on; no numbers, no ids). Deletion clears counters, summary, setting and the learning-off entry; the nightly consistency job checks the three tables.
- `apps/api` now depends on `@vouch/i18n` (workspace), only to name catalog entries in that export.

## Known limits

- A reset races an event still in the queue: that event can recreate a counter with one count. Accepted: the next reset or the 60-day expiry clears it, and nothing is read back to the student.
- Impressions that were never swiped dilute the like rate of a feature slightly; the same for every feature, so the taste difference is unaffected.
