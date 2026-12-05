# Phase 16 — Profile v2 and interaction tracking: Completion Report

- **Branch:** `claude/lucid-rubin-foq2uj` (from `main`). PR: "Phase 16 — Profile v2 and interaction tracking".
- **Plan:** `docs/phases/PHASE-16.md`; approval, decisions D1–D7 and the stage log in `docs/PROGRESS.md`.
- **ADRs:** 0048 (dependency overrides), 0049 (columns and catalogs), 0050 (prompts and text rules), 0051 (requirements and upgrade migration), 0052 (relationship style, visibility, dealbreakers), 0053 (server-side onboarding), 0054 (interaction log), 0055 (signals route), 0056 (erasure, export, lawful), 0057 (notice draft 3 and profiling).
- **Runbook:** `docs/runbooks/recommendations-ingestion.md`. **Data model:** `docs/data-model.md` (Phase 16 section, measured storage).

**Approved: Phase 16 complete** (owner, 2026-12-05), decisions 1–6 accepted, after the beta-plan load re-run in section 3. Phase 15 stays paused. **Nothing in this phase changes deck ranking** (that is Phase 17).

## 1. What was built

| Stage                           | What                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0. Audit, Windows, same-college | Dependency overrides for the audit findings (ADR 0048); Windows migration globs and dev script; only-my-college check                                                                                                                                                                                                                                      |
| 1. Profile v2 data              | Typed columns (looking for, relationship style and visibility, interests, lifestyle, languages, home state, height, course, dealbreakers), versioned catalogs (`GET /v1/catalogs/profile`), a `prompts` section, shared text rules (no links or phone numbers), active-profile requirements with an upgrade path for existing profiles, seed data          |
| 2. Onboarding and editing       | Server-side onboarding (steps, completion with the list of what is missing), 12-step flow and editing on web and mobile from `features-core`                                                                                                                                                                                                               |
| 3. Interaction tracking         | Monthly-partitioned `discovery.interactions` (kinds 1–10, no report kind), events from deck, swipes, passes, matches, unmatches, blocks and chat milestones; `POST /v1/discovery/signals`; kill switch `recs.tracking`; erasure, export and lawful-scope handling; legal-hold copy-out; daily maintenance job; notice `2026-12-draft-3`; Grafana dashboard |
| 4. Hardening                    | Abuse tests, mutation check (20/20), measured row size and growth, tracking on/off load comparison, e2e, screenshots, this report                                                                                                                                                                                                                          |

**Numbers:** endpoints 135 → **140**, events 30 → **35**; `contracts:diff` shows no breaking changes against `main`. Interactions: **182 bytes a row** measured (planning figure was 240).

## 2. Feature checklist

✅ done and tested · 🔑 needs keys · ⛔ blocked

### Owner decisions

| #   | Decision                                                                                    | Status | Test                                                                                                                                                            |
| --- | ------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Impressions 60 days, others 180; inbox 7 days for `discovery`; row size and growth measured | ✅     | `test/db/interactions.test.js` "retention", `test/platform/events.test.js` (7-day inbox), `test/db/measure-interactions.test.js`; table in `docs/data-model.md` |
| D2  | Hindi for short enums and visibility explanations only                                      | ✅     | `packages/i18n` tests                                                                                                                                           |
| D3  | Diet by group only; `prefer_not` never matches; languages and home state never dealbreakers | ✅     | `profiles/domain.test.js`, `profile-abuse` "invalid catalog ids"                                                                                                |
| D4  | No deck rebuild for the new fields                                                          | ✅     | `profiles/use-cases.test.js`                                                                                                                                    |
| D5  | `recs.tracking` default true; off in production, on in staging                              | ✅     | `render.yaml`; `interactions.integration` "the kill switch"                                                                                                     |
| D6  | DESIGN.md differences recorded                                                              | ✅     | `PHASE-16.md` section 0                                                                                                                                         |
| D7  | Interest group 11                                                                           | ✅     | `packages/contracts` catalog tests                                                                                                                              |

### Features

| Feature                                                                               | Status | Test                                                                                                                                                                   |
| ------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Profile v2 fields, catalogs, prompts                                                  | ✅     | `test/db/profile-v2.test.js`, `profiles/use-cases.test.js`, contracts tests                                                                                            |
| Invalid catalog ids and values refused, nothing saved                                 | ✅     | `phase16/profile-abuse` "invalid catalog ids and values"                                                                                                               |
| Links and phone numbers refused in prompts and bio                                    | ✅     | `phase16/profile-abuse` "links and phone numbers"                                                                                                                      |
| Completion with missing fields refused with the list                                  | ✅     | `phase16/profile-abuse` "completing onboarding with missing fields"                                                                                                    |
| Hidden or matching-only relationship style never on another person's card             | ✅     | `phase16/profile-abuse` "a relationship style that is hidden…", `profiles/views.test.js`                                                                               |
| Upgrade of existing profiles (pending until complete, `profile_upgrade`)              | ✅     | `test/db/profile-v2.test.js`, `hidden-reasons.test.js`                                                                                                                 |
| Onboarding and editing, web                                                           | ✅     | `apps/web/e2e/match.spec.js` (12 steps, v2 card)                                                                                                                       |
| Onboarding and editing, mobile                                                        | ✅     | `apps/mobile` tests, typecheck, CI "Mobile bundle"                                                                                                                     |
| Every interaction kind written once from its own event                                | ✅     | `phase16/interactions.integration` "likes, matches, chat milestones…"                                                                                                  |
| A report is never a taste signal                                                      | ✅     | `interactions.integration` "a report is never a taste signal"                                                                                                          |
| Signals only for served cards, once a day, buckets only                               | ✅     | `interactions.integration` "signals: only served cards…"                                                                                                               |
| Oversized batches, raw dwell, unknown kinds, yourself, strangers                      | ✅     | `interactions.integration` "abuse: …"                                                                                                                                  |
| Signals rate limit (fails closed)                                                     | ✅     | `interactions.integration` "the rate limit refuses a flood"                                                                                                            |
| Kill switch                                                                           | ✅     | `interactions.integration` "the kill switch"                                                                                                                           |
| Erasure and export cover the log                                                      | ✅     | `interactions.integration` "the export lists…", `test/db/user-data.test.js`                                                                                            |
| Lawful `activity` scope: counts only, no other person named                           | ✅     | `phase15a/legal`                                                                                                                                                       |
| Legal-hold copy-out before a partition is dropped                                     | ✅     | `test/db/interactions.test.js` "retention"                                                                                                                             |
| A partition is never dropped inside retention                                         | ✅     | `test/db/interactions.test.js` "never dropped inside retention", mutation check                                                                                        |
| Real deck serving writes impressions with build id and positions                      | ✅     | `interactions.integration` "real deck serving…"                                                                                                                        |
| Client signal buffer (buckets, once per card, flush on background, no device storage) | ✅     | `features-core/test/signals.test.jsx` (8)                                                                                                                              |
| Notice `2026-12-draft-3`, asked again at the next sign-in                             | ✅     | `privacy-notice.test.js`, `phase14/privacy`, `a11y.spec.js`                                                                                                            |
| Authz matrix covers every endpoint (140)                                              | ✅     | `security.integration` (every route), `definitions.test.js`                                                                                                            |
| Mutation check                                                                        | ✅     | `scripts/mutation-check.js`: **20/20 killed** (5 new: bio length, prompt required, relationship-style visibility, hidden style not a dealbreaker, partition retention) |
| Interactions recorded end to end in a browser                                         | ✅     | `e2e/match.spec.js` (impression, likes and match rows exist)                                                                                                           |
| Load: swipes with signals, tracking on vs off                                         | ✅     | section 3                                                                                                                                                              |
| Clean clone                                                                           | ✅     | section 5                                                                                                                                                              |
| Real provider needing keys                                                            | —      | none: no new keys or dependencies                                                                                                                                      |

**Blocked: none.** **Needs keys: none.**

## 3. Load and measurements

**Row size** (`MEASURE_INTERACTIONS=1`, 400,000 rows, realistic kind mix, worst-case index order): heap 86 B + indexes 96 B = **182 B a row**. One student's day is about 90 rows (16 KB): 1,000 daily active students grow **16 MB a day** and settle near **2.0 GB**; 5,000 students about 82 MB a day and 10 GB. Impressions are 44% of rows but a fifth of the steady state. Table in `docs/data-model.md`.

**Load on the real beta plan** (ADR 0028: Postgres 0.5 CPU, 1 GB, `shared_buffers` 256 MB; API pinned to 1 CPU with `taskset`; k6 on other cores; `load/run-host.sh` with `LOAD_PG_CPUS=0.5 LOAD_PG_MEM=1G LOAD_PG_SHARED_BUFFERS=256MB LOAD_PG_CACHE=640MB API_PIN=0 K6_CPUSET=2,3`; 120 s, 20 swipes a second, one burst of 100, a signal with 80% of swipes):

|                                                  | Tracking on   | Tracking off  |
| ------------------------------------------------ | ------------- | ------------- |
| Requests, errors                                 | 10,709, 0     | 9,138, 0      |
| `POST /v1/swipes` p50 / p95                      | 6.3 / 21.5 ms | 6.3 / 40.8 ms |
| `GET /v1/deck` p50 / p95                         | 6.1 / 344 ms  | 6.5 / 345 ms  |
| `POST /v1/discovery/signals` p50 / p95           | 4.7 / 20.3 ms | —             |
| Outbox: most unpublished, oldest age             | 0 rows, 0 s   | 0 rows, 0 s   |
| Postgres CPU (share of one core), average / peak | 16.9% / 53%   | 15.9% / 52%   |
| Dead-letter jobs, failed jobs                    | 0, 0          | 0, 0          |
| Interaction rows written                         | 6,295         | 0             |

Swipe p95 with tracking on is lower than off (21.5 vs 40.8 ms, noise in the burst), and deck p95 is the same (344 vs 345 ms): tracking on is within 10% of off, with no errors, no dead letters and outbox lag 0 s (limit 5 s). Postgres averages 17% of its 0.5 CPU. **Observation:** deck p95 (about 345 ms) is above the 300 ms SLO in both runs; it is the deck read during the burst of 100 and the deck worker sharing the API's one core, not tracking. Worth a look before launch. The API was a host process, not the container image (the image could not be built here).

**Earlier run** (Postgres at 1 CPU, no API limit; superseded by the table above) (`load/run-host.sh`, k6 `load/k6/beta-10x.js`, 100 s, scale 0.16 = 20 swipes a second plus a one-off burst of 100 swipes, with a signal for 80% of swipes, Postgres at 1 CPU, API as a host process on a 4-core machine shared with k6):

|                                        | Tracking on         | Tracking off        |
| -------------------------------------- | ------------------- | ------------------- |
| Requests, errors                       | 8,890, 0            | 7,637, 0            |
| `POST /v1/swipes` p50 / p95 / p99      | 6.5 / 14.8 / 161 ms | 5.9 / 14.7 / 204 ms |
| `GET /v1/deck` p50 / p95               | 5.2 / 142 ms        | 5.2 / 241 ms        |
| `POST /v1/discovery/signals` p50 / p95 | 4.8 / 13.4 ms       | —                   |
| Outbox: most unpublished, oldest age   | 1 row, 0 s          | 51 rows, 0 s        |
| Dead-letter jobs                       | 0                   | 0                   |
| Interaction rows written               | 5,065               | 0                   |

Tracking on is within 10% of off at p50 (+9%) and p95 (+1%); the target (outbox lag under 5 s, no dead-letter growth) is met. A second check in-process (three runs of 27 swipes each, `MEASURE_TRACKING=1`): on 6.4 / 6.9 / 5.9 ms, off 5.9 / 8.0 / 7.0 ms: indistinguishable from noise.

**Limits of this run, stated plainly:** the API image could not be built here (the container build has no npm access), so the API ran as a host process without the 1 CPU limit and shared cores with k6 and Postgres. With Postgres at the beta plan's 0.1 CPU the same load saturates it (swipe p50 about 4 s) with tracking on **and** off, so the beta plan's Postgres CPU is the limit, not tracking. The beta-plan run above replaces this caveat for Postgres; the API image run (`load/run.sh`) is still to do before launch. `load/load-prepare` was also fixed: it created tokens without session rows, which every route rejects since single login (Phase 15A).

## 4. Decisions taken without the owner (most secure, private and simple)

1. Signals are batched, bucketed (dwell 1–3), once per card and kind a day, only for cards the viewer was served; a failed send is dropped, never retried (ADR 0055).
2. The row time is clamped to at least 25 days old, so a client cannot backdate into a dropped partition.
3. Under a legal hold, a person's rows are copied out before the partition drops, and removed when the hold ends (ADR 0056).
4. The lawful `activity` scope returns counts only; it never names another person.
5. Inbox retention is 7 days for the high-volume `discovery` consumer (D1).
6. The signal buffer's default timers are wrapped, because a browser throws "Illegal invocation" when `setInterval` is called as a method. This broke every web screen showing a card in Stage 3 (found by the e2e run, fixed in `3e23a5d`, guarded by a unit test).

## 5. Verification

- **CI** (`3e23a5d`): all six jobs green (lint, format, boundaries, tests; invariant tests; web build, bundle budget and e2e; mobile bundle; mobile native build; compose and image).
- **Local full API suite:** 667 passing; 14 tests in six Phase 10/15 files (media uploads, Path 2, club proofs) fail here on the committed code **before** this phase's changes too: this sandbox's `undici` rejects a `content-length` header those tests set. They pass in CI.
- **Mutation check:** 20/20 killed (`node scripts/mutation-check.js` in `apps/api`).
- **Web e2e:** `match.spec.js` passes with the v2 onboarding, v2 card and interaction rows.
- **Contracts:** `contracts:check` clean; `contracts:diff` against `main`: no breaking changes.
- **Clean clone:** a fresh checkout of the branch at the last commit runs `pnpm install --frozen-lockfile`, lint, typecheck and the contracts tests (result recorded in `docs/PROGRESS.md`).
- **Screenshots** (`docs/phases/assets/`): `phase16-web-interests.png`, `phase16-web-prompt.png`, `phase16-web-card-v2.png` (after). The before state is `phase12-web-deck.png` and `phase12-web-photos.png`.

## 6. Owner checks

1. **Staging:** sign up, go through the 12 onboarding steps, see v2 cards in the deck, like and pass; the Recommendations ingestion dashboard shows rows arriving.
2. **Production:** `recs.tracking` stays off until you and your lawyer review notice `2026-12-draft-3` (`render.yaml`); turn it on with the flag (`docs/runbooks/recommendations-ingestion.md`).
3. **Lawyer:** notice draft 3 (profiling wording) and the 180-day and 60-day retention.
4. **Before launch:** run `load/run.sh` with the API image; look at deck p95 (about 345 ms, SLO 300 ms) under a burst.
