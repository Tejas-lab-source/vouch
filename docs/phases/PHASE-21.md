# Phase 21 — People Search: Start Plan

**Status:** approved in the owner's single "do everything in one run" message (2026-12-07). ADRs 0087 to 0094 are **accepted — pending owner review**. The completion report is `phase-21-search-completion-report.md`.

**Branch:** `claude/phase-21-search`, from `origin/main` (`9255251`, Phase 20 merged). Never merged to `main` by me. Flags `search.v1` and `search.cross_college` are **off** by default and **off in production** (`render.yaml`). `PRIVACY_NOTICE_VERSION` is not changed.

## What it is

A Search tab: find a specific person by first name (fuzzy), college, graduation year, course, age range, interests or home state. Opt-in for the person found ("Who can find me in Search": nobody, my college, all colleges). Ranked by how many filters match with a stable pseudo-random tie-break. Anti-browsing minimums, 20 results and 2 pages, no counts. Only action: Like (silent, non-oracle). Abuse detection feeds the admin review queue and the Phase 18 restriction mechanism.

## Part A (Phase 20 follow-ups, done first)

1. "Verify your face to go Private" button on web and mobile with a return to Privacy settings.
2. Presigned photo URL TTL default 300 s.
3. The flaky "passes are buffered" matching test made deterministic.

## Decisions (ADRs)

| ADR  | Decision                                                                |
| ---- | ----------------------------------------------------------------------- |
| 0087 | Discoverability model (nobody / my_college / all_colleges)              |
| 0088 | Eligibility reuse (discovery `eligibleAmong`, safety, `profileViewFor`) |
| 0089 | Visible-fields-only matching (masked view)                              |
| 0090 | Query minimums and limits                                               |
| 0091 | Ranking without leaking counts                                          |
| 0092 | Search-log minimisation and abuse detection                             |
| 0093 | Like from search (silent, non-oracle, `source = 'search'`)              |
| 0094 | Engine: Postgres pg_trgm + unaccent + fuzzystrmatch                     |

## Stages (committed and pushed after each)

| Stage | Content                                                                                                                                                 |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | This plan, ADRs, roadmap and progress rows.                                                                                                             |
| 1     | Contracts (additive), env and flags, migrations (profiles view + index, identity view, matching source, platform role, search schema), module skeleton. |
| 2     | Search use cases: settings, filters, query, ranking, like, limits, activity log, abuse detection, restriction, retention job, events, consumers.        |
| 3     | Admin (anomaly queue, audited detail, discoverability on the user panel), notifications untouched, export, metrics, Grafana.                            |
| 4     | features-core, web, mobile, i18n (en + hi), onboarding step and Settings → Privacy.                                                                     |
| 5     | Tests (matrix, visible-fields, minimums, non-oracle like, limits, abuse, logs, sync, fuzzy), Playwright, mobile tests, latency run, docs, report, PR.   |

## Assumptions made without asking (more in the completion report)

- Cross-college stays inside the discovery cluster.
- Only the first name is searched. Year is filterable and shown only on public profiles.
- Filters never use hidden fields, even for active matches.
- Search likes are silent (like Radar waves).
- The activity log is not in the data export.
