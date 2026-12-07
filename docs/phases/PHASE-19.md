# Phase 19 — Gossip ☕ (anonymous campus posts): Start Plan

**Status:** approved in the owner's single "build it end to end" message (2026-12-06): the message approves the start plan and the ADRs. ADRs 0072 to 0078 are **accepted — pending owner review**. The completion report is `phase-19-gossip-completion-report.md`.

**Branch:** `claude/phase-19-gossip`, from `origin/main` (`5968711`). Never merged to `main` by me. The `gossip.v1` flag is **off** by default and **off in production** (`render.yaml`).

## What it is

A "Gossip ☕" tab of short anonymous text posts by verified students. It is anonymous to other students and **not** anonymous to Vouch. Approved posts also appear in the Club Feed with a distinct label. Everything is scoped to the reader's own college.

## The rules that shaped the design

1. **Fail closed.** A post is created `pending`. It becomes `live` only after the instant identity filter (Layer 1), the blocklist (Layer 1b) and the OpenAI text moderation (Layer 2) all pass, or after a moderator approves it. Any error, timeout, 429, malformed answer, quota hit or missing data means HOLD, never live (ADR 0073).
2. **The author is never returned.** `author_id` is stored (for staff, for lawful requests, for safety) and appears in no user-facing response, socket event, feed item, push, export of other people or public event (ADR 0072). A test walks every Gossip and feed response for author-identifying fields.
3. **Identity leaks are blocked at submit.** Real names (users at that college, fuzzy), a bundled common-first-names list, phone numbers, emails, handles, links, roll numbers and room-plus-branch hints (ADR 0074).
4. **Harm is never published.** Threats, sexual violence, self-harm, hate and harassment are blocked. The poster sees a kind, specific screen where it matters (support resources for self-harm and sexual violence; an urgent staff queue and legal hold for threats) (ADR 0075).
5. **Retention.** Normal expired or deleted posts are hard-deleted after `GOSSIP_PURGE_DAYS`. Blocked threats, reported and removed posts are kept for legal retention or a hold (ADR 0076).
6. **Feed.** Approved posts at least one hour old are mixed into `GET /v1/feed` as labelled cards, capped per page, ranked by unique reactors, hideable per user (ADR 0077).
7. **Abuse limits.** Account age, daily cap, cooldown, length, no links, no edits, repeat-offender restriction through the Phase 18 mechanism (`feature = 'gossip'`), weighted reports that hide at once (ADR 0078).

## Stages (one continuous run, committed and pushed after each)

| Stage | Content                                                                                                                                                                                                                              |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0     | This plan, ADRs 0072 to 0078, roadmap and progress rows.                                                                                                                                                                             |
| 1     | Contracts (http, events, jobs, env, error codes), module scaffold, migrations (schema, role, grants, published names view), production guard, privacy layer for Gossip routes (no request logs, no validation values, Sentry scrub). |
| 2     | Moderation pipeline: normaliser, identity filter, blocklist, text-moderation adapter (`openai` and `fake`), fail-closed decision, sensitive-topic routing, BullMQ job with retries.                                                  |
| 3     | Posts, reactions, reports, expiry, retention, deletion and ban handling, feed integration, admin panels and actions (including the audited reveal-author), metrics, Grafana and alerts.                                              |
| 4     | Clients: web, mobile, shared hooks, strings, accessibility.                                                                                                                                                                          |
| 5     | Tests (red-team and safe corpora, fail-closed, anonymity, limits, roles, e2e, k6), documents, runbook, completion report, pull request.                                                                                              |

## Assumptions (every choice I made myself, always the safer or more private one)

These are repeated and extended in the completion report.

- The consent is its own versioned consent (`GOSSIP_CONSENT_VERSION`), purpose `gossip`, with the text version stored. `PRIVACY_NOTICE_VERSION` is not changed.
- Reports use a separate route (`POST /v1/gossip/posts/{id}/report`), not `POST /v1/reports`: that route's body names a person, and a Gossip report must never name the author.
- The reporter's weight comes from safety's `reporter_standing` through a new additive safety API method.
- Every dependency failure holds the post (never publishes). A post held for a failure waits for a human, not for a retry loop, after the job's retries are used.
- Support and helpline content come from config (`GOSSIP_SUPPORT_*`), never from code. With none configured, the screens say how to reach Vouch support (`SUPPORT_EMAIL`).
- The first-names list is a small bundled list of common Indian first names, written for this project (no third-party data), so there is no license to carry. It can be extended by an admin through the blocklist editor (category `name`).
- Moderators see posts and the reason category, never the author. Only an admin can reveal an author, and every reveal is written to `platform.pii_access_log` and the audit log.
