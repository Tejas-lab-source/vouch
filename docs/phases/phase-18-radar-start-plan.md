# Phase 18 — Vouch Radar (v1): Start Plan

**Status:** **Approved: start Phase 18** (owner, 2026-12-06), with the changes under "Owner decisions and changes" below. ADRs 0064 to 0071 are accepted.

**Branch:** `claude/lucid-rubin-foq2uj` (the branch this session is bound to; the roadmap's `phase/NN-name` rule is overridden by that setting). Its Phase 17 pull request (#16) is merged, so the branch was brought up to `main` (`35803cd`) by a fast-forward, with no force-push and no rewritten history. Never merged to `main` by me.

## Stage 0 housekeeping, results

| Question                                     | Answer                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does remote `main` contain Phases 15B to 17? | **Yes.** `origin/main` is `35803cd` ("Merge pull request #16"). Commits `20bf016` (Phase 17 Stage 0) to `c97d69e` (last Phase 17 commit) are ancestors of it.                                                                                                                                                          |
| PR #16?                                      | **Merged** (`2026-12-06T06:12:10Z`). PRs #12 (15A), #13 (15B), #14 (college import) and #15 (Phase 16) are merged too. No open PRs.                                                                                                                                                                                    |
| Stale Phase 17 row in `PROGRESS.md`          | Fixed: **Approved, 2026-12-06** (`50d7c1a`, its own commit).                                                                                                                                                                                                                                                           |
| Is `main` behind?                            | **No.** Nothing to bring up to date. My earlier "ahead 6, behind 49" came from a stale local copy of `origin/main`; `git fetch` fixed it. The local `main` branch (`073749c`) is still old and unused; if you want it tidy, `git branch -f main origin/main` is safe (it only moves a local pointer). I did not do it. |
| Next phase number                            | **18.** `ROADMAP.md` lists only Phases 1 to 15 (15A, 15B, 16 and 17 live in `PROGRESS.md` and `docs/phases/`). Phase 18 is added to both, as you asked. Phase 15 (deploy and launch, task P15.6) is still "In progress"; Radar is built before launch, like 15A to 17.                                                 |

**Read before planning:** `docs/legal/sgi-note.md` (the only file in `docs/legal`; there is no standalone privacy-notice document, the notice text is in `apps/web/src/entities/privacy-notice/PrivacyNoticeText.jsx` with version `PRIVACY_NOTICE_VERSION = 2026-12-draft-4`), `docs/data-model.md`, `docs/ARCHITECTURE.md`, ADRs 0029, 0032, 0036, 0041, 0054 to 0063, `platform/pii-crypto.js`, `platform/flags.js`, `platform/rate-limit.js`, `platform/logger.js`, `platform/observability.js`, `discovery/adapters/pg/candidate-source.js` (`readCheck`), `safety/adapters/redis/block-cache.js`, `identity/application/biometric.js` (consents), `matching/application/swipe.js`.

## What I found that shapes the design

1. **Every visible person is already verified.** The badge is `verification_method` (`college_email` → "College verified", otherwise "ID verified"), and only `active` accounts with a visible profile can appear anywhere. So `all_students` equals "any eligible student" (ADR 0067). This is a question for you below.
2. **`readCheck` is not the whole eligibility rule.** It covers active, college rule, blocks, bans and "already swiped". Mutual preferences and dealbreakers live in the deck's `discovery.candidateFilters` steps. To honour "reuse, do not duplicate", discovery gets one additive in-process method (for example `eligibleAmong(viewerId, ids)`) that runs the same filter steps and the same `readCheck` for a list of ids. The deck path is unchanged.
3. **A wave cannot use `POST /v1/swipes` as it is**: it refuses a target that was not served in the deck (`NOT_SERVED`). ADR 0066 adds a `source` column and an in-process `waveLike` on matching.
4. **`matches_only` visibility needs a published view** of active matches (`matching.active_matches_v`); none exists today.
5. **The API's Sentry has no scrubber** (the web, admin and mobile clients do). Stage 2 adds one, with a test.
6. **The rate limiter throws** when a limit is exceeded; a ping that is "too soon" must instead return the current state. The ping gate therefore uses a Redis `SET NX PX` key, and the limiter is used for nearby and waves.
7. **Safety `context` widening (`profile`, `chat`, `post`, `club`) is flagged by `contracts:diff` as an input change** (ADR 0041 avoided it with a separate route). I will check in Stage 1 whether adding `radar` is accepted; if not, the fallback is a separate additive route `POST /v1/reports/radar` with the same body. The database check constraint widens either way (expand-only).
8. **Redis is not a problem**: about 0.9 KB per active user, at most about 18 MB at 20,000 people on Radar at once, against 256 MB and an alert at 179 MB (ADR 0065).

## Owner decisions and changes (2026-12-06, with "Approved: start Phase 18")

0. **Bug fixed in the design first: matched people.** The read check excludes everyone the viewer swiped on, so a matched pair could never appear and `matches_only` would always be empty. Matched pairs take a separate eligibility path (ADR 0067): block, ban, hidden, deleted, restriction, visibility and session rules still apply, "already swiped" does not. The card shows "Matched · Open chat" (opens the existing conversation), never Wave. Invariants added to Stage 6.
1. **No default visibility.** The consent screen requires an explicit choice between `matches_only` and `all_students` (`nobody` stays available in Settings). `verified_students` is renamed `all_students` everywhere.
2. People you passed or liked, who are not matched, stay excluded in v1.
3. `PRIVACY_NOTICE_VERSION` is **not** bumped. Radar has its own versioned consent (the consent text version is stored with the consent record, ADR 0070). A privacy notice update is drafted for the lawyer. **`radar.v1` stays off in production, also in the Phase 15 beta launch, until the owner confirms legal review.**
4. `expo-location` approved, **foreground only**. The app config must not request iOS "Always" or Android background location, and a CI check fails if any background location permission appears (Stage 5).
5. If `contracts:diff` rejects widening the report `context`, use `POST /v1/reports/radar` without asking.
6. No appeal in v1. Auto-restriction by reports is **weighted by `safety.reporter_standing`** (low-standing and coordinated reporters count as 0 or together as one), and every automatic restriction goes to an admin review queue with its reports attached (ADR 0069).
7. Thresholds, all `RADAR_*`: 3 weighted reporters in 7 days; a ping faster than 30 m/s is **discarded**, and only 3 of them in 24 hours restrict; more than 8 distinct cells in an hour **freezes by hiding** the person for the rest of the hour and never restricts alone (hiding is safer than keeping a stale cell visible, ADR 0071); session 60 minutes by default, 120 at most.
8. Order: Radar now; `radar.v1` ships OFF in the Phase 15 beta launch.

## What I will build

**Stage 1: safety feature restrictions, consent, error codes** (ADR 0069, 0070)

- `safety.feature_restrictions`, the published view `safety.active_feature_restrictions_v`, events `feature.restricted.v1` and `feature.restriction_lifted.v1`; admin routes `GET/POST /v1/admin/restrictions` and `POST /v1/admin/restrictions/{id}/lift`, audited in one transaction; the "Restrictions" admin panel.
- Consent purpose `radar`: `POST/DELETE /v1/me/consents/radar`, event `user.radar_consent_withdrawn.v1`.
- Error codes (each with a user message and status): `FEATURE_RESTRICTED` (403), `RADAR_ACCURACY_TOO_LOW` (422), `RADAR_NOT_ACTIVE` (409), `RADAR_HIDDEN` (403). `CONSENT_REQUIRED` (403) is added too (it does not exist yet).
- Report context `radar` (or the separate route, see point 7).

**Stage 2: the radar module, backend** (ADR 0064, 0065, 0068, 0070)

- `pnpm new-module radar`, registered in `modules/index.js`; its own DB role (`vouch_radar`) and expand-only migrations: `radar.settings`, `radar.private_zones`. `dependsOn`: identity, profiles, safety, discovery, matching.
- `POST/DELETE /v1/radar/session`, `POST /v1/radar/ping`, `GET/PUT /v1/me/radar-settings`, `GET/POST/DELETE /v1/me/radar/private-zones`.
- `domain/cell.js` (geohash 7), snapping before anything else, accuracy refusal, ping gate, Redis GEO and expiry keys, the `radar.sweep` job (every minute), hide-me-now, session auto-off.
- Redaction: pino paths, API Sentry `beforeSend`, no location in metrics or events; the sentinel-scan test.
- Config: `RADAR_*` env vars (validated in `packages/contracts/src/env.js`): `RADAR_SESSION_MINUTES` (60), `RADAR_SESSION_MAX_MINUTES` (120), `RADAR_PING_MIN_SECONDS` (300), `RADAR_MAX_ACCURACY_M` (200), `RADAR_CROWD_MIN` (3), `RADAR_ZONES_MAX` (5), `RADAR_NEARBY_PER_MINUTE` (12), `RADAR_WAVES_PER_HOUR` (20), `RADAR_MAX_CELLS_PER_HOUR` (8), `RADAR_MAX_SPEED_MPS` (30), `RADAR_AUTORESTRICT_REPORTS` (3), `RADAR_AUTORESTRICT_DAYS` (7), and the two secrets `RADAR_ZONE_SECRET` and `RADAR_ANGLE_SECRET` (required when the flag is on in production; names only here).
- Flag `radar.v1`: off by default, allowlist rollout, kill switch, delivered through `GET /v1/config`.

**Stage 3: nearby** (ADR 0064, 0067, 0071)

- `GET /v1/radar/nearby?band=`: GEOSEARCH, expiry filter, `eligibleAmong` (read check, mutual preferences, dealbreakers, blocks in both directions through the block cache), visibility and private-zone rules, band from cell centres, crowd rule, HMAC angle, `activity`, cards from the profile card cache.
- Rate limits, cell cap, speed check and the `radar.anomaly.v1` event; graceful "try again" (TEMPORARILY_UNAVAILABLE) under Redis or database pressure; never a skipped safety check.

**Stage 4: wave, reports, auto-restriction** (ADR 0066, 0069)

- `matching.swipes.source`, `matching.active_matches_v`, matching `waveLike`, `POST /v1/radar/wave/{userId}`; `swipe.recorded.v1` gets an optional `source` that the recs consumers ignore.
- Radar reports, auto-restrict on 3 distinct reporters in 7 days, auto-restrict from `radar.anomaly.v1`.

**Stage 5: clients and admin**

- Web: feature registered in `features.js` (`home.tabs`, behind `radar.v1`), pages in `apps/web/src/pages/radar`; the browser position is read only while the Radar page is open and a session is active.
- Mobile: route and tab behind the flag, **foreground permission only** (no background location key in `app.config.js`); shared hooks in `packages/features-core`.
- UI in the Direction E tokens (`#D62828`, Poppins and Inter): animated rings labelled by band, dots at the server angle, band chips, countdown, "Hide me now", consent screen, settings with visibility and "Mark this place as private" (no map), cards with Wave and Report, and the three empty states.
- Admin: restrictions panel, "Radar flagged" queue, radar reports.

**Stage 6: proof and docs**

- Invariants (`apps/api/test/invariants`): no coordinates, cells, metres or finer timestamps in any response; raw position never in the database, Redis, logs, Sentry, events or metrics; mutual preference, block (both directions, instant), ban, hidden, restriction, visibility; lone person never very close; private zone invisibility; expiry and sweeper; rate limits and cell cap; the grid-walking attacker simulation.
- Unit, module and web e2e tests (Playwright with mocked geolocation); mobile bundle check; mutation check on `cell.js`, the band function and the crowd rule.
- k6: ping plus nearby at realistic concurrency, reported against the 800 ms target; Redis memory per active user measured.
- `docs/legal/privacy-notice-radar-draft.md` (for lawyer review, not final), `docs/runbooks/radar.md`, `docs/recommendations/DESIGN.md` untouched (radar signals are out of scope), `docs/PROGRESS.md`, `CHANGELOG.md`, the completion report `docs/phases/PHASE-18-REPORT.md`.

After every stage: lint, format, boundaries, typecheck, tests and `contracts:check` run, the stage is committed, pushed and reported to you.

## What I will not build

Campus spot check-ins, Club Feed event check-ins, radar signals in recommendations, background location, an in-app notification list, a map, a "pass" button on Radar (cards can only be waved at, reported or ignored on the device), exact last-seen, any change to the privacy notice **version**.

## Files and modules I expect to touch

- New: `apps/api/src/modules/radar/**`, `packages/contracts/src/http/radar.js`, `packages/contracts/src/events/radar.js`, `apps/web/src/pages/radar/**`, `apps/mobile/src/routes/(tabs)/radar.jsx` and `apps/mobile/src/pages/radar/**`, `packages/features-core/src/radar/**`, `apps/admin/src/pages/panels` (restrictions and radar queues), `docs/runbooks/radar.md`, `docs/legal/privacy-notice-radar-draft.md`.
- Additive changes: `safety` (restrictions, report context, auto-restriction), `identity` (consent purpose and event), `matching` (`source`, `active_matches_v`, `waveLike`), `discovery` (`eligibleAmong`; consumers ignore `source = 'radar'`), `platform/logger.js` and `platform/observability.js` (redaction, Sentry scrub), `packages/contracts` (env, errors, jobs, events), `render.yaml` and `.env.example` (names only).

## New dependencies (need approval)

- **`expo-location`** (the Expo SDK version that matches the app's SDK), foreground permission only. Needed for the phone's position on mobile. Nothing else: the geohash is our own code, the web uses the browser's `navigator.geolocation`, and Redis GEO is built in.

## Decisions I need from you

1. **Default visibility** (ADR 0067). With `matches_only`, people who are not matches cannot see each other, so no first wave can happen until someone picks `all_students`. My recommendation: keep `matches_only` as you specified, show the choice on the consent screen so it is a knowing decision, and measure how many switch. Alternatives: default `all_students`, or no default.
2. **Already-swiped people on Radar.** Anyone you passed or liked in the deck would not appear on your Radar (the read check excludes them). My recommendation: keep it for v1.
3. **Privacy notice.** The notice **version is not bumped** (a bump makes every user accept the notice again at the next sign-in). The Radar consent is separate and carries its own wording; `radar.v1` stays off in production until your lawyer has reviewed the draft. Agree?
4. **`expo-location`** approval (above).
5. **Report context.** If `contracts:diff` rejects widening `context`, I use a separate route `POST /v1/reports/radar`. OK to decide that in Stage 1 without asking again?
6. **No appeal for a Radar restriction in v1**: the user is told "Radar isn't available for your account right now" with a support contact, and an admin can lift it. Acceptable?
7. **Thresholds** are env-configurable: auto-restrict at 3 distinct reporters in 7 days; implausible movement above 30 m/s (about 108 km/h); at most 8 distinct cells an hour; session 60 minutes by default, 120 at most. OK as defaults?
8. **Ordering.** Phase 15's launch work (P15.6) is still open. Radar goes first, as 15A to 17 did. OK?

## How I will verify it

Lint, format, `check:boundaries`, typecheck, `contracts:check` and `contracts:diff`, the secrets scan, the full API test suite with Testcontainers, the invariants suite, a mutation check on the new pure code, web e2e, the mobile bundle, the k6 load test, a Redis memory measurement, and CI green on all jobs after each stage.

## Risks

- Boundary tracing by a determined attacker (residual risk, stated in ADR 0071; mitigations are friction, not a guarantee).
- A bad `contracts:diff` result on the report context (fallback above).
- The privacy notice and the consent wording need a lawyer before production; the draft is not legal advice.

➡️ Reply **"Approved: start Phase 18"** to begin Stage 1 (with your answers to the eight questions, or "go with your recommendations"), or tell me what to change.
