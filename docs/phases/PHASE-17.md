# Phase 17 — Recommendation system: ranking, learning, collaborative filtering and tuning: Start Plan

Status: **started by the owner on 2026-12-05 ("NEW PHASE — Phase 17"). By the owner's instruction for this phase only, there is no approval gate: build every stage in order, CI green after each, then the report and the PR, then stop.**

- Branch: `claude/lucid-rubin-foq2uj`, restarted from `main` (`23f9ecc`, PR #15 merged).
- Design source: `docs/recommendations/DESIGN.md` (R3, R4, R5, R6). Where the prompt and the design differ, the prompt wins. DESIGN.md is updated at the end to match what was built.
- Rules: most secure, most private, simplest option within the approved stack; decisions in ADRs from **0058**, and in the report under "Decisions taken without the owner". Additive contracts, expand-only migrations. Outside providers behind ports with dev adapters. Never merge, force-push, rewrite history or touch production. Never ask for keys. No stopping for accounts, keys or Render services: `render.yaml` entries and runbooks only.
- A check that stays red after three serious attempts is recorded as a blocker; everything independent of it is finished, and it is revisited at the end.

## 0. Flags, switches and gates (one place)

| Flag / setting                 | Default            | Meaning                                                                                                                                                                                                                |
| ------------------------------ | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recs.ranking.v1`              | **on**             | R3 scorers, congestion, variety, exploration and reasons. Off returns to the Phase 16 ranker (recency, completeness, new user, exposure cap). Dealbreaker filters stay on (they are the student's own rule, ADR 0059). |
| `recs.learning`                | **off everywhere** | R4: taste and reciprocity scorers. Percentage rollout for A/B. Counters are collected regardless (when tracking is on), so the data exists at the gate.                                                                |
| `recs.cf`                      | **off**            | R5: the collaborative scorer. Also needs a usable model version.                                                                                                                                                       |
| `recs.tracking`                | as Phase 16        | Counters and the log stop when it is off.                                                                                                                                                                              |
| Student: "Personalise my deck" | on                 | Off: no learning scorers and counters stop updating for that student.                                                                                                                                                  |

## 1. Stage 0 — Deck performance first

Phase 16's beta-plan load test: `GET /v1/deck` p95 about 345 ms during bursts, because deck builds share the API's one core.

1. **A separate worker process.** `ROLE=worker` already exists (event consumers, jobs, relay). `api` serves HTTP only and `ws` sockets only, so the public API process needs both. **New role `serve`** (HTTP and sockets, no workers), added to the `ROLE` enum (additive). Production: `vouch-api` becomes `ROLE=serve` and a new Render background worker `vouch-worker` runs `ROLE=worker`. Staging stays one `ROLE=all` process (smallest plan, no SLO). `load/compose.yml` and `load/run-host.sh` run the two processes.
   - **Cost (Render, Singapore):** Starter worker 0.5 CPU / 512 MB is about **$7 a month**; Standard 1 CPU / 2 GB about **$25 a month**. The plan chosen in this stage is set by the load test.
2. **Queue priority and jitter.** Deck builds use BullMQ priorities: first decks and empty decks (priority 1), eligibility changes (2), routine refills (5). A waiting lower-priority job with the same id is promoted. Deck TTL gets a random offset of ±2 h (24 h ± 2 h).
3. **First deck on `profile.onboarded.v1`** already exists (Phase 16, ADR 0053); it now uses priority 1, and a test proves the deck is ready before Discover.
4. **Cold deck.** When Redis is unavailable or no deck exists, `GET /v1/deck` serves a small per-cluster list (cached in the API process for 60 s), ranked by the profile scorers only, with every safety filter applied (blocked, banned, hidden, only-my-college, already swiped, mutual preferences). Tested with Redis stopped.
5. **Load test on the beta plan:** API 1 CPU, worker 1 CPU (or the chosen plan), Postgres 0.5 CPU / 1 GB; target `GET /v1/deck` p95 under 100 ms and swipe p95 unchanged during the 100-swipe burst.

## 2. Stage 1 — R3: profile-based ranking (on at launch)

**Data.** `Candidate` (contracts, additive) gains the v2 fields: `lookingFor`, `interests`, `drinking`, `smoking`, `workout`, `diet`, `languages`, `course`, `dealbreakers`, `relationshipStyle` (already published by `profiles.candidates_v`; a hidden style is never published). The candidate source reads them.

**Filters** (`discovery.candidateFilters`, both directions): dealbreakers on `lookingFor` (exact), `smoking` (never vs sometimes/often), `diet` (group only), `relationship_style` (compatibility group: monogamy against ethical non-monogamy, polyamory, relationship anarchy, something casual). `not_sure`, `prefer_not` and unanswered never exclude. Languages and home state are never filters.

**Scorers** (0–1, weights `DISCOVERY_WEIGHT_*`): intent (same 1, short-term and figuring out 0.5, long-term and short-term 0.25, anything and new friends 0), shared interests (Jaccard), lifestyle fit (share of matching answers both gave, `prefer_not` ignored), shared language (light), relationship-style fit (only when no dealbreaker; the style is published to matching only when not hidden, and a style that is `matching_only` still counts here because matching is its purpose), plus recency, completeness (now Profile v2 completeness), new user and the exposure cap.

**Fairness and variety.** Congestion control: a candidate with more than `RECS_CONGESTION_PENDING` (30) unanswered incoming likes is down-weighted; counts come from a new published view in matching (`matching.like_backlog_v`, counts only). Variety: no more than 3 in a row with the same top interest (the first interest the person picked), plus the existing same-college rule. Exploration: 1 slot in 5 (`RECS_EXPLORATION_RATE` 0.2) is a good-enough candidate from outside the top ranks, seeded per build; the slot kind is stored with the build and written to the interaction log with `deckBuildId` (new `slot` column, additive).

**"Why am I seeing this?"** Each deck entry stores 1–2 reasons computed at build time, as codes with parameters (clients translate): shared interests, same looking for, shared language, same course, same college, shared lifestyle answers, new on Vouch, and a plain fallback. `GET /v1/deck` returns them in an additive `why` field; web and mobile show a small "Why this person?". Reasons are built only from fields on both cards. They never mention a like, a chance of a like back, taste, a hidden or matching-only field, a dealbreaker or the exploration slot. A test checks every reason kind against these rules.

## 3. Stage 2 — R4: learning from swipes (built, off until its gate)

- **Counters in Redis**, per student per feature (each interest id, looking-for value, lifestyle value, diet group, course id): `shown` and `liked`, plus totals and a window of the last 100 swipes. One pipelined command per event, from the consumer that writes the interaction log (impression adds `shown`, like adds `liked`, pass counts a swipe). Selectivity: a like from a student whose like rate over the last 100 swipes is above `RECS_SELECTIVITY_THRESHOLD` (0.8) counts proportionally less (never below 10%).
- **Durability.** A job every 5 minutes snapshots changed counters to `discovery.taste_counts (user_id, feature, shown, liked)`, primary key only, so updates stay HOT, and writes a compact summary (about 32 strongest weights, about 200 bytes) to `discovery.taste_summary` and Redis. A missing Redis key reloads from Postgres. Keys expire after 60 days of inactivity and reload on demand. A Redis memory gauge feeds an alert at 70%.
- **Scorers.** Taste (smoothed formula from DESIGN.md), reciprocity (the candidate's summary applied to the viewer's features), and relevance = sqrt(P(viewer likes) × P(candidate likes back)); it replaces the profile scorers only when both have at least `RECS_MIN_SWIPES` (30) swipes, else R3 scoring.
- **Controls** (Settings → Privacy, web and mobile): "Personalise my deck" (off: no learning scorers and counters stop) and "Reset my recommendations" (clears Redis and Postgres counters and summary). Routes `GET/PUT /v1/me/recommendations` and `POST /v1/me/recommendations/reset`.
- **Gate** (in the runbook): only after launch, with enough swipes, the Stage 5 load test passing, and an A/B test.

## 4. Stage 3 — R5: "people like you also liked" (built, off until its data gate)

- **`apps/recs-trainer`** (Python 3.12, numpy + scipy; one extra, `psycopg[binary]`, to read and write Postgres, justified in an ADR; pinned, each at least two weeks old; `ruff` and `pytest` as dev tools only). It reads training data through a read-only published view of the last `RECS_R5_WINDOW_DAYS` of likes, matches and conversation milestones (weights like 1, match 3, ten messages 5; passes as weak negatives), trains implicit-feedback ALS with 32 dimensions, and writes `discovery.user_vectors (user_id, model_version, vector float4[32])` plus a model record (version, data size, offline metrics, trained_at, usable). Reciprocity needs a second vector (the student as a target), stored as `appeal float4[32]` in the same row (ADR).
- **Offline evaluation is built in:** hold out each student's latest likes; recall@10 and NDCG@10 against the R4-style feature baseline. A version is **usable** only if it beats the baseline by `RECS_R5_MIN_LIFT` (0.10) and the data has at least `RECS_R5_MIN_USERS` (3,000 active) and `RECS_R5_MIN_SWIPES` (200,000).
- **A synthetic generator** (simulated students with hidden tastes) proves in CI that the trainer learns and the evaluation and the gate work.
- **`cf` scorer:** reciprocal dot product (both directions), only with a usable model version, flag `recs.cf` (off). Deleting an account removes its vectors. No vector extension.
- **Render cron** (nightly, off-peak IST) in `render.yaml`, with a runbook.

## 5. Stage 4 — R6: tuning tools

Experiments on top of flags (variants with weights and a salt, stable hash assignment recorded once per student, each variant a ranker config, **one running ranking experiment at a time enforced by a unique index**, admin panel to view and start or stop, audited). A daily metrics job into `discovery.recs_metrics_daily` per variant (good conversations per active student a week, matches per 100 likes, share of active students with a match, share of likes to the top 10%, D7 and D30 return, reports and blocks per 1,000 impressions, deck build p95 and fallback rate). A "Recommendations" Grafana dashboard. A monthly fairness report (exposure and like distribution, Gini, top-10% share, new-user exposure, exposure by gender in aggregate only, never by religion, caste, language, home state or diet). The runbook `docs/runbooks/recommendations.md`.

## 6. Stage 5 — Privacy, safety and hardening

Privacy notice `2026-12-draft-4` (marked for lawyer review) with re-consent; export includes the taste summary in plain words; deletion clears counters, summaries, vectors and experiment assignments; lawful export excludes derived taste data. Tests: safety always beats ranking; no API response exposes scores, taste, reciprocity, variants or one-sided likes; failure tests (Redis down, counters lost, scorer throws or times out, safety filter fails closed, no trainer or old model, every kill switch without a deploy). Load at the 20,000-student rate (20 swipes a second, bursts of 100) with R3, R4 and cf on against off: deck p95 under 100 ms, build p95 under 300 ms, taste lag under 5 s, outbox lag under 5 s, no errors or dead letters, Redis memory per student and Postgres growth. Authz matrix for every new route, mutation checks on ranking, reasons and reciprocity, a clean clone, web e2e (onboard → first deck ready → reasons → personalise off and reset), mobile typecheck and export, before and after screenshots, the report, the checklist, DESIGN.md, the owner list and the PR.

## 7. Contracts, migrations and ADRs

- **Contracts (additive):** `ROLE` gains `serve`; `Candidate` gains the v2 fields; `GET /v1/deck` cards gain `why`; `deck.served.v1` gains optional `slots`; routes `getRecommendationSettings`, `setRecommendationSettings`, `resetRecommendations`; admin routes for experiments and the fairness report; jobs (`discovery.tasteSnapshot`, `discovery.metricsDaily`, `discovery.fairnessMonthly`); env vars `RECS_*`; notice version.
- **Migrations (expand-only):** `matching.like_backlog_v`; `discovery.interactions.slot`; `discovery.taste_counts`, `taste_summary`, `taste_settings`; `user_vectors`, `recs_models`; experiments, assignments, metrics and fairness tables; the trainer role and its grants.
- **ADRs from 0058:** worker role, queue priority and cold deck; dealbreakers and compatibility groups; reasons; counters, snapshot and summaries; relevance and gates; student controls; trainer and its dependencies; experiments; metrics and fairness; notice draft 4 and lawful scope.

## 8. Risks

- **A separate worker doubles process cost**, and the load stack cannot build the API image in this sandbox; the load runs use host processes like Phase 16 (stated in the report).
- **Python in CI** is a new toolchain; it is isolated in its own job.
- **Learning on small data** is noise: the minimum swipes, the exploration slots and the off-by-default flags are the protection.
- **A cold deck from Postgres** is more load than Redis; it is cached 60 s per cluster, and bounded by a pool limit.
