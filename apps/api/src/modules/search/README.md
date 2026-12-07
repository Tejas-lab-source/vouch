# search

- **Purpose:** People Search (Phase 21, ADRs 0087 to 0094): find a specific person by first name and/or filters, only if they opted in, only on fields the searcher may see, with anti-browsing limits, a silent Like, abuse detection and no counts or history exposed to anyone.
- **Public API (`api.js`):** `discoverabilityOf(userId)` (the staff user panel), `admin.{listAnomalies,getAnomaly,reviewAnomaly}` (wrapped by the admin module, which owns role checks and audit).
- **Routes:** `GET /v1/search/people`, `POST /v1/search/like/{targetId}`, `GET /v1/search/filters`, `GET|PUT /v1/me/search-settings`; staff: `GET /v1/admin/search/anomalies`, `GET …/{id}` (audited), `POST …/{id}/review`. The whole route family logs no request line, query string, body or validation value.
- **Depends on:** identity (`search_users_v`: college, graduation year), profiles (`search_people_v` masked view, the name key `profiles.search_norm`, cards through `getCardsFor`/`profileViewFor`), discovery (`eligibleAmong`: preferences, dealbreakers, blocks, bans), matching (`searchLike`, a like with `source='search'`), safety (restrictions, via events), platform (flags, rate limiter, Redis).
- **Events emitted:** `search.discoverability_changed.v1`, `search.anomaly.v1` (kind and counts; no query, no target). **Consumed:** `user.deleted.v1`, `match.created.v1`, `feature.restricted.v1`.
- **Tables owned:** schema `search` (`settings`, `activity`, `anomalies`). `activity` holds a keyed hash of the filter shape, the filter count, whether a name was used and at most 3 matched target ids; **never** query text. Purged after `SEARCH_LOG_RETENTION_DAYS` (30) by `search.purgeActivity` (daily). `search.tick` (every 10 minutes) publishes the queue and choice gauges.
- **Redis:** short-lived only: `search:shown:<user>` (who was shown in the last hour: only they may be liked), `search:likes:<user>` (daily like counter), `search:liked:<user>:<target>` (once per target per week), anomaly and limit counters.

## Rules in one place

- **Query minimum (ADR 0090):** a name of at least 3 letters, or at least 2 other filters (the age bounds count as one). Otherwise `VALIDATION_FAILED` with a hint and no results. 20 per page, 2 pages. No total anywhere; `hasMore` only on page 1.
- **Matching (ADR 0091, as built):** when a name is given it **must** match (fuzzy first-name key: prefix, trigram ≥ 0.45, or edit distance ≤ 1, ≤ 2 from 6 letters) and the other filters only add to the score. With no name, **every** given filter must match. The score (matching filters) is never sent. Ties: `HMAC(searcher|target|UTC day)`, never alphabetical or by signup.
- **Visible fields only (ADR 0089):** a filter matches a person only on a field the searcher could see on that person's card. Public profiles: everything. Private (or never chose): only the owner's chosen preview fields. Age, name (first name only, never a last name), college and badge are always visible. Graduation year is matched and shown only for public profiles.
- **Eligibility (ADR 0088):** discoverability allows the searcher, no block either way, the target has not passed the searcher, mutual preferences and dealbreakers pass (`eligibleAmong`, with the searcher's own swipes and matches exempt so a person can be found again), target and searcher active and not search-restricted, profile complete and not hidden. Everything returned goes through `getCardsFor`, so a private profile shows only its preview card and a private person without a face-verified cover is not returned at all.
- **Like (ADR 0093):** always `200 {ok:true}`. It counts only for a person shown to the searcher in the last hour, within the daily cap (20) and once per target per week, through `matching.searchLike`; anything else is dropped silently. A mutual like is an ordinary match and chat. Nothing is sent to the other person.
- **Abuse (ADR 0092):** four patterns (same target, blocked or passed, query variants, repeated limit hits), each flagged once a day, to an admin queue with a summary only. `SEARCH_ANOMALY_RESTRICT_COUNT` flags in 7 days restrict Search (`feature='search'`). The person sees only generic messages.
- **Names:** `domain/name.js` is the JavaScript twin of the SQL function `profiles.search_norm`; a corpus test compares them.

## Tests

`test/modules/search/`: `domain.test.js` (unit), `eligibility` (matrix), `visible-fields`, `behaviour` (query rules, no counts, like non-oracle, fuzzy names, index sync, settings, log and metric hygiene, retention), `abuse` (limits, the four patterns, auto-restriction, admin queue and audited detail), `perf` (in-process p95), plus clients: `packages/features-core/test/search.test.jsx`, `apps/mobile/test/search.test.jsx`, `apps/web/e2e/search.spec.js`.

Runbook: `docs/runbooks/search.md`.
