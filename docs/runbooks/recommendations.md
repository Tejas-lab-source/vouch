# Runbook — recommendations (Phase 17)

How to turn the recommendation features on, test a change, tune them, switch them off, and what
to do when one breaks. Design: `docs/recommendations/DESIGN.md`. Decisions: ADRs 0058 to 0062.
Ingestion and the interaction log have their own runbook (`recommendations-ingestion.md`).

All switches are **feature flags** (Admin console → Flags, or the SQL below). They take effect
within 30 seconds, with no deploy. A stored flag decides; without one, the default in the table.

| Flag               | What it controls                                                          | Default                         |
| ------------------ | ------------------------------------------------------------------------- | ------------------------------- |
| `recs.tracking`    | The interaction log, and learning with it (R4 needs it)                   | env `RECS_TRACKING_ENABLED`     |
| `recs.ranking.v1`  | R3: profile scorers, reasons, fairness rules. Off = the pre-Phase-17 deck | **On**                          |
| `recs.learning`    | R4: learned relevance from swipes (percentage rollout allowed)            | Off                             |
| `recs.cf`          | R5: "people like you also liked" (also needs a usable model)              | Off                             |
| `recs.experiments` | Ranking tests. Off = everyone gets the current settings                   | On (no test runs until started) |

## Turning on R4 (learning from swipes)

Gate, all of these:

1. `recs.tracking` is on in production, and the privacy notice `2026-12-draft-4` has been
   reviewed by the lawyer and accepted by students (Settings shows the version).
2. At least **2 weeks of interaction data** and about **1,000 students with 30+ swipes** (R4
   applies only to a pair when both have `RECS_MIN_SWIPES`, 30). Check:

   ```sql
   SELECT count(*) FROM discovery.taste_summary WHERE swipes >= 30;
   ```

3. Grafana → Recommendations: _Taste update lag_ under 5 s, _Taste counter errors_ at 0,
   outbox lag under 5 s, no dead letters.
4. Redis memory ratio under 50% (alert is 70%). Expect about 6 KB per student with counters.

Turn on: `recs.learning` with a **percentage rule of 10%**, wait a day, check the checks again,
then 50%, then 100%. Then start an A/B test (below) with variant `no_learning` (`{"learning":
false}`) to prove it helps.

**Stop**: set `recs.learning` to off. Students keep their counters; decks go back to R3 at their
next build (within 24 hours, or at once for anyone who swipes through their deck).

## Turning on R5 (collaborative filtering)

Gate, all of these:

1. R4 has run for 4+ weeks and an A/B test showed it is not worse than R3.
2. The trainer is set up (below) and has run for a week.
3. The newest model record says it is usable:

   ```sql
   SELECT version, trained_at, users, swipes, usable, reason, metrics->>'lift' AS lift
   FROM discovery.cf_models ORDER BY version DESC LIMIT 7;
   ```

   `usable` is true only with ≥ 3,000 students, ≥ 200,000 swipes and an offline NDCG@10 lift of
   at least 5% over R4. Until then the trainer records why (`reason`) and the API ignores it.

4. Grafana: _model in use_ = 1, _age_ under 8 days.

Turn on `recs.cf` for 10%, then run an A/B test with variant `no_cf` (`{"cf": false}`).

**Trainer login (owner, once, no keys in chat):** in the production database run
`CREATE ROLE vouch_recs_trainer_login LOGIN PASSWORD '<a long random password>' IN ROLE vouch_recs_trainer;`
then in Render → `vouch-recs-trainer` → Environment, set `RECS_TRAINER_DATABASE_URL` to that
login's connection string. Cost: a Starter cron, about 7 USD a month at most, usually under 2.
Trigger the first run from the Render dashboard ("Trigger run") and read its log: it prints a JSON
line with `usable` and the reason.

## Running an A/B test

Rules: **one at a time** (the system refuses a second), **two weeks at least**, change **one
thing**.

1. Admin console → "Start a ranking test". Name it, say what you expect, name the variant,
   give the share of students (usually 50) and the change as JSON, for example
   `{"weightInterests": 0.6}`. Allowed: the ten scorer weights (0 to 2), `explorationRate`
   (0 to 0.3), `learning: false`, `cf: false`. Nothing else is accepted, and no safety rule can
   change.
2. Students join as their decks are built (within a day); the panel shows how many have joined.
3. Read **Grafana → Recommendations** (variants are lines) or the "Recommendation metrics"
   panel after 14 days.
4. **Decision rule.** The variant wins only if all of this holds over the last 7 days of the
   test:
   - good conversations per active student is **at least 5% higher** than control;
   - reports and blocks per 1,000 cards are **not higher**;
   - the top-10% like share is **not higher**;
   - the share of active students with a match is **not lower**;
   - deck build p95 is under 300 ms and the cold-deck rate has not risen.
     Otherwise it does not win; under 5% either way is "no difference" (one campus is small).
5. Admin console → "Ranking tests" → Stop (it asks for a note). To adopt a winner, change the
   defaults in render.yaml (`DISCOVERY_WEIGHT_*`, `RECS_EXPLORATION_RATE`) and deploy; the stored
   test stays as the record.

## Tuning weights

Weights are environment values in render.yaml (`DISCOVERY_WEIGHT_*`, `RECS_EXPLORATION_RATE`,
`RECS_CONGESTION_PENDING`). Change one, and only after a test says so. If a bad value is already
live: set `recs.ranking.v1` to off (back to the pre-Phase-17 deck) while fixing it.

## Kill switches (no deploy, within 30 seconds)

| To stop…                              | Set to off         |
| ------------------------------------- | ------------------ |
| Everything new (back to the old deck) | `recs.ranking.v1`  |
| Learning from swipes                  | `recs.learning`    |
| Collaborative filtering               | `recs.cf`          |
| The running test (all go to control)  | `recs.experiments` |
| The interaction log and learning      | `recs.tracking`    |

Decks already built keep serving until they expire (24 hours) or the student refills.

## When something breaks

| What you see                                                                                         | What it means and what to do                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Redis down or full (alert above 70%)                                                                 | Students get the **cold deck** (profile-ranked per cluster; safety filters still apply). Restore Redis; deck builds resume on their own. Nothing is lost: counters reload from Postgres. |
| Taste counters lost (Redis restart)                                                                  | Nothing to do. On the next swipe a student's counters reload from the 5-minute Postgres snapshot (`vouch_taste_reloads_total` rises).                                                    |
| Taste lag above 5 s, outbox lag above 5 s                                                            | The discovery event queue is behind. Check _Events waiting for discovery_; scale the worker (Standard plan) if it stays behind.                                                          |
| Deck worker slow or backed up                                                                        | Existing decks keep serving (24 hours); new students are built first. Check build p95 and the `fast` queue; add a worker if needed.                                                      |
| Odd decks after a weight change                                                                      | Set `recs.ranking.v1` off, then fix the weights.                                                                                                                                         |
| A scorer errors or times out                                                                         | The ranker skips it (fails open); logs show `scorer failed`. Safety filters fail **closed**. If a scorer keeps failing, ship the fix.                                                    |
| `vouch_cf_model_usable` is 0                                                                         | The trainer has not run, or its newest model failed a gate. Read `discovery.cf_models` (`reason`), and the cron log in Render. cf is off by itself meanwhile.                            |
| Trainer cron failed                                                                                  | Look at the Render log. The old model keeps serving up to 8 days, then cf turns itself off. Re-run with "Trigger run".                                                                   |
| The metrics job has not run for over 30 hours                                                        | Check the `bulk` queue and the job's log; run it by enqueuing `discovery.metricsDaily` from the console if needed. Data is recomputed for the last two days, so nothing is lost.         |
| Fairness report missing                                                                              | It runs on the 2nd; enqueue `discovery.fairnessMonthly` by hand.                                                                                                                         |
| Fairness numbers moved (top-10% share or exposure Gini rising, new profiles under 0.5 of the others) | Raise `RECS_EXPLORATION_RATE` or the new-user weight through a test; do not edit decks by hand.                                                                                          |

## Postgres size as Vouch grows

**Target on the beta plan (0.5 CPU / 1 GB): when 100 students open their decks within 2 seconds, deck p95 is at most 800 ms; steady state stays under 100 ms** (owner decision, ADR 0063). Measured on the beta plan: steady about 14 ms; launch burst 282–386 ms with the worker holding back statistics consumers while Postgres is slow (532 ms without). Why it is not lower: Postgres at 0.5 CPU is held to its CPU quota during the burst; with 2 CPUs the same burst is 31.5 ms.

> **Before a planned launch or campus announcement, upgrade Postgres to at least 1–2 CPUs; move to at least 1 CPU / 2 GB permanently before ~20,000 students.**

| Students     | Postgres CPU / memory | What was measured                                               |
| ------------ | --------------------- | --------------------------------------------------------------- |
| up to ~2,000 | 0.5 CPU / 1 GB        | steady fine; launch burst deck p95 282–386 ms (target ≤ 800 ms) |
| ~2,000       | 2 CPU / 1 GB          | launch burst deck p95 31.5 ms                                   |
| 20,000       | 1 CPU / 2 GB at least | the Phase 17 load run (0.5 CPU / 1 GB could not hold it)        |

Plans are changed in the Render dashboard (a short restart). Watch `vouch_consumer_deferral_max_seconds`: if it stays above a few seconds, the database is too small; statistics are late, never lost.

## Monthly fairness report

The admin panel "Fairness report" and the Grafana panel show, for the last month: how evenly
profiles were shown (Gini; 0 is equal), the share of likes going to the top 10% of profiles, how
new profiles were shown compared with others, and gender in aggregate (groups under 20
profiles are hidden). It never shows religion, caste, language, home state or diet. Read it
monthly; if exposure of new profiles is under half that of others, or the top-10% like share
keeps rising, run a test with more exploration.

## What the privacy side needs

- Students can switch learning off (Settings → Privacy → "Personalise my deck") and reset it;
  both take effect at once and are honoured by learning, the trainer and the data export.
- A student's export includes their taste summary in words and their test groups.
- Deleting an account removes counters, summary, vectors, test assignments and report marks.
- Lawful-request exports do not include taste data, vectors or test groups.
