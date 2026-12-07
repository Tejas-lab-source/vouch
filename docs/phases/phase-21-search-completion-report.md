# Phase 21 completion report: People Search (flags off) + Phase 20 follow-ups

Status: **Report sent.** Branch `claude/phase-21-search`. Not merged. `search.v1` and `search.cross_college` are **off by default and off in production** (`render.yaml`: `SEARCH_ENABLED=false`, `SEARCH_CROSS_COLLEGE_ENABLED=false`). `PRIVACY_NOTICE_VERSION` is unchanged (`2026-12-draft-4`).

## Part A: Phase 20 follow-ups

1. **"Verify your face to go Private"** button when Private is unavailable for `no_face_verification` (web and mobile, en + hi), returning to Privacy settings afterwards.
2. **Presigned photo URL TTL** default is now 300 s (env default, `.env.example`, ADR 0082, runbook).
3. **"passes are buffered…" matching test** is deterministic (no timing dependence). **It also flaked on main:** the old version failed 1 run in 5 on the same machine; the new version passed 10 of 10 locally; one CI run then showed it still raced the deck-build queue (a queued build with the same job id is dropped while an earlier one is finishing), so the deck builds are now run through the job handler and the test no longer depends on the queue.

## What was built (Part B)

- **Module** `apps/api/src/modules/search` with its own DB role and expand-only migrations (pg_trgm, unaccent, levenshtein; `profiles.search_norm`; masked views), a README, manifest and `discoverabilityOf` API.
- **Endpoints** (auth, zod, rate limits, fixtures): `GET /v1/search/people`, `POST /v1/search/like/{targetId}`, `GET/PUT /v1/me/search-settings`, `GET /v1/search/filters`. Events `search.discoverability_changed.v1` and `search.anomaly.v1`. Contracts additive; `contracts:check` and `contracts:diff` clean.
- **Search:** a given name must match (first name only, fuzzy, transliteration folds); other filters add to the score; with no name every given filter must match. Name of at least 3 letters or at least 2 other filters. 20 per page, 2 pages, candidate cap 300. Ranking by number of matching filters, tie-break `HMAC(searcher, target, day)`. No totals; "no results" is identical whether none matched or matches were hidden.
- **Eligibility:** discoverability allows the searcher; no block either way; target has not passed the searcher; mutual preferences through discovery `eligibleAmong`; not banned, deleted, hidden, incomplete or search-restricted; searcher verified, active and not restricted. Every result goes through `getCardsFor` / `profileViewFor` (private profiles give the preview only).
- **Visible-fields-only matching** for every filter; last names never matched or shown.
- **Like:** matching path with `swipes.source='search'`; mutual like gives a match and chat. The response is always `{ok:true}` (not an oracle); one like per target per week, daily cap, passed targets can be liked; no notification, no history, no "who searched me".
- **Limits:** 30 searches per day plus a per-minute limit, generic messages.
- **Abuse detection (silent):** same-target narrow queries, searching someone who blocked or passed the searcher, query-variant bursts, repeated limit hits. Flags go to an admin queue (summary only; audited detail view); auto-restriction through Phase 18 `feature='search'` with the generic `FEATURE_RESTRICTED` message.
- **Log minimisation:** no raw queries; keyed hashes plus at most 3 matched ids; 30-day purge job; nothing in request logs, Sentry or metric labels.
- **Clients:** web and mobile Search tab (behind `search.v1`: bar, filters, chips, results, Like, empty/limit/restricted/error states), onboarding discoverability screen (nothing preselected), Settings → Privacy "Who can find me in Search", admin queue / detail / restrict-lift and discoverability on the user panel. en + hi strings, Direction E tokens, accessibility checks.
- **Ops:** metrics, Grafana dashboard `search.json` (16 dashboards total), alerts "Search p95 above 800 ms" (10 min) and "Search anomaly review queue above 10" (1 h), runbook `docs/runbooks/search.md`, privacy notice draft `docs/legal/privacy-notice-search-draft.md` (**DRAFT — pending lawyer review**), ADRs 0087–0094 with as-built notes, ARCHITECTURE §15D, design-system Phase 21 section, k6 script `load/k6/search.js`.

## Tests

| Suite                                                                          | Result                                                                                         |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| API `test/modules/search` (7 files)                                            | 96 passed (domain 19, visible fields 22, eligibility 26, abuse 8, behaviour, perf 1, search 1) |
| API search + platform directories together                                     | 284 passed (40 files)                                                                          |
| Contracts / features-core / i18n / api-client                                  | 1415 / 95 / 26 / 12                                                                            |
| Web unit / mobile unit / admin unit                                            | 22 / 25 / 11                                                                                   |
| Web e2e `search.spec.js`, `privacy.spec.js`                                    | both passed                                                                                    |
| typecheck, lint (max-warnings 0), prettier, boundaries, contracts:check / diff | clean                                                                                          |

**Eligibility matrix (26):** every row passes, including discoverability by college, blocks both ways, passed-by-target, mutual preferences, banned / deleted / hidden / incomplete / search-restricted targets, and unverified / restricted searchers. **Visible fields (22):** for course, home state and interests, a private profile that hides the field is not matched and does not rank higher; shown, public and never-chose (treated as private) cases behave as specified; graduation year only for public profiles; age on the card; first name only.

**Abuse detection (8):** the per-minute limit answers a generic RATE_LIMITED and repeated hits are flagged; the daily like cap drops extra likes silently with the same answer; same-target, blocked-or-passed (which looks like "no results") and variant-burst signals are flagged; three kinds of flag in a week restrict Search silently with the generic message; the admin queue lists patterns without any query and the detail view is audited and logged; non-staff cannot reach the queue.

## Latency

In-process measurement (real Postgres and Redis, the whole HTTP path; k6 is not installed here), 40 people, 300 searches, 4 at a time (one searcher per worker): **p50 35 ms, p95 53 ms, p99 81 ms, max 90 ms** against the 800 ms target, 0 failures. The data set is small; the database cuts to 300 candidates before per-person work. `load/k6/search.js` was **not run**.

## Assumptions

- `null` discoverability reads as `nobody`; existing users are migrated to `nobody` plus a one-time prompt.
- The onboarding choice is enforced in the clients (the finish button stays disabled); the server does not block onboarding completion (ADR 0087).
- A given name must match; other filters only add to the score (ADR 0091). With no name, all given filters must match.
- Cards show a first name only, also for public profiles. Graduation year is matched and shown only for public profiles.
- Age is on every card, so age matching is allowed for private profiles too.
- Only people shown to the searcher in the last hour can be liked.
- One keyed hash per search in the activity log; anomaly flags dedupe once a day per signal.
- While `search.cross_college` is off, "all colleges" behaves as "my college".
- Non-decomposing letters (ø, æ, ß, đ, ł) are folded like `unaccent`; a corpus test compares the JavaScript and SQL name keys.

## Known limitations and residual risks

- A typo of more than one edit in the name ("Snha" for "Sneha") is not found.
- The blocked-user and passed-user cases are covered by the eligibility matrix, not by the Playwright e2e.
- No scale test: the latency run uses 40 people. Run k6 against staging with realistic volume.
- The Postgres extensions (pg_trgm, unaccent, fuzzystrmatch) must be allowed on production Postgres; the migration creates them and fails if they are not allowed.
- The Hindi strings are for native review. The privacy notice section is a draft.
- Narrow queries by a determined person can still probe whether a known person has opted in; limits, the weekly like cap and silent detection reduce, not remove, that risk.

## Before turning `search.v1` on (owner)

1. Set `SEARCH_RANK_SECRET` and `SEARCH_LOG_SECRET` (the API refuses to start with Search on and no secrets).
2. Confirm the three extensions on production Postgres and run the migrations.
3. Lawyer review of the privacy notice draft, then bump `PRIVACY_NOTICE_VERSION` in a separate change.
4. Run `load/k6/search.js` against staging; check the dashboard and both alerts fire in a test.
5. Brief the review team on `docs/runbooks/search.md` (anomaly queue, stalking reports, restrict / lift).
6. Roll out with an allowlist first, then everyone.

**Later, for `search.cross_college`:** a separate legal and safety review (cross-college discoverability widens who can be found), a second allowlist beta, and a check that the college filter and discoverability options read correctly in the clients.
