# Phase 20 — Private / Public Profiles: Start Plan

**Status:** approved in the owner's single "build it end to end" message (2026-12-07). ADRs 0080 to 0086 are **accepted — pending owner review**. The completion report is `phase-20-profile-privacy-completion-report.md`.

**Branch:** `claude/phase-20-profile-privacy`, from `origin/main` (`bbb5165`). Never merged to `main` by me. The `profile.privacy.v1` flag is **off** by default and **off in production** (`render.yaml`).

## What it is

Two profile modes. **Public**: everyone eligible sees the full profile (today). **Private**: before a mutual match others see a _preview card_ (first name, age, verified badge, college, one cover photo, plus any details the owner chose to show, and a teaser); after a match both see everything. Hidden photos are stored under a private prefix and served only through short-lived signed URLs to the owner, active matches and staff.

## Decisions (ADRs)

| ADR  | Decision                                                                                        |
| ---- | ----------------------------------------------------------------------------------------------- |
| 0080 | Visibility model, preview card, flag semantics, the dealbreaker inference limit                 |
| 0081 | Cover photo rule: approved + face-matched to the account's own template; fallback; hide if none |
| 0082 | Private photo storage, signed URLs, mode-switch move job, CDN purge, nightly consistency check  |
| 0083 | One access function `profileViewFor`; `getCardsFor` and `getStaffCards`; the bypass test        |
| 0084 | Card cache holds both variants, never per viewer; invalidation list                             |
| 0085 | Recommendation reasons use viewer-visible fields; leak rules                                    |
| 0086 | Migration of existing users (public + one-time prompt) and rollout                              |

## Stages (one continuous run; committed and pushed after each)

| Stage | Content                                                                                                                           |
| ----- | --------------------------------------------------------------------------------------------------------------------------------- |
| 0     | This plan, ADRs 0080 to 0086, roadmap and progress rows.                                                                          |
| 1     | Migrations, contracts (additive), env and flag, the access function, preview and full cards, cache variants, privacy API, events. |
| 2     | Private storage: signer, move job, CDN purge port, nightly check, CDN check script.                                               |
| 3     | Apply on every surface (deck, matches, chat, radar, blocked list, reasons, push, sockets, staff), the bypass test.                |
| 4     | Web and mobile screens, admin panels, strings (English and Hindi).                                                                |
| 5     | Tests (matrix, leak invariant, storage, e2e), metrics and Grafana, k6, docs, report, PR.                                          |

## Out of scope (v2)

Requesting more photos, screenshot protection, per-field "everyone / matches only" for public profiles.
