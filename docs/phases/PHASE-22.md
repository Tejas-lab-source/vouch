# Phase 22 — Chat Games: Start Plan

**Status:** approved in the owner's single "do everything in one run" message (2026-12-07). ADRs 0095 to 0102 are **accepted — pending owner review**. The completion report is `phase-22-chat-games-completion-report.md`.

**Branch:** `claude/phase-22-chat-games`, from `origin/main` (Phase 21 merged, `6012b91`). Not merged to `main` by me. Flags `chat.games.v1` and `chat.games.nudges` are **off** by default and **off in production** (`render.yaml`). `PRIVACY_NOTICE_VERSION` is not changed.

## What it is

Nine small games two matched people can play inside their chat: Truth or Dare, Would You Rather, This or That, Two Truths and a Lie, Compatibility Quiz, Never Have I Ever, Emoji Movie Guess, 20 Questions, Guess My Answer; plus a Campus Edition deck per college. Invite and consent, chill and (opt-in) flirty levels, strict dare rules, curated decks with a linter, moderated free text, pressure detection, optional nudges.

## Decisions (ADRs)

| ADR  | Decision                                             |
| ---- | ---------------------------------------------------- |
| 0095 | Game model inside chat (message kind + server state) |
| 0096 | Invite and consent flow                              |
| 0097 | Intensity levels (chill, flirty; no explicit level)  |
| 0098 | Dare rules, content policy, deck linter              |
| 0099 | Curated decks and Campus Edition                     |
| 0100 | Free-text moderation and pressure detection          |
| 0101 | Nudges                                               |
| 0102 | Data and retention                                   |

## Stages

0. Plan and ADRs. 1. Engine, migrations, decks and linter, API, sockets, moderation, nudges. 2. Clients (features-core, i18n, web, mobile, admin). 3. Tests, metrics and Grafana, k6, docs, report, PR.
