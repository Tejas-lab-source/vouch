# Phase 23 — Events: Start Plan

**Status:** approved in the owner's single "do everything in one run" message (2026-12-07). ADRs 0103 to 0112 are **accepted — pending owner review**. The completion report is `phase-23-events-completion-report.md`.

**Branch:** `claude/phase-23-events`, from `origin/main` (Phase 22 and the radar test fix merged, `39b3bf0`). Not merged to `main` by me. Flags `events.v1`, `events.private_venues` and `events.trips` are **off** by default and **off in production**; `PRIVACY_NOTICE_VERSION` is not bumped.

## What it is

Student-hosted and organiser-hosted events (chai meetups, sports, movie and game nights, study groups, club nights; and, behind separate flags, house and farmhouse parties and trips) with host applications, per-event approval, area-only locations with a delayed private address reveal, join requests with waitlists, safety features, ratings and host accountability, an Events tab and feed cards.

## Decisions (ADRs)

| ADR  | Decision                                     |
| ---- | -------------------------------------------- |
| 0103 | A new `events` module reusing clubs patterns |
| 0104 | Categories and risk tiers                    |
| 0105 | Host application, approval, probation        |
| 0106 | Per-event approval routing                   |
| 0107 | Location privacy and delayed address reveal  |
| 0108 | Joining and the attendee model               |
| 0109 | Money rules (no in-app payments)             |
| 0110 | Safety features                              |
| 0111 | Ratings and host accountability              |
| 0112 | Feed, notifications and retention            |

## Stages

0. Plan and ADRs. 1. Contracts, env, migrations, module (hosts, events, joins, address, ratings, jobs, admin). 2. Backend tests. 3. Clients (features-core, i18n, web, mobile, admin). 4. Metrics and Grafana, e2e, load check, docs, report, PR.
