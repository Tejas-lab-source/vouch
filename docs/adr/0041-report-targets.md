# 0041 — Reports on posts and clubs

- Status: Accepted (owner, Phase 15B Start Plan and approval of 2026-11-30)
- Phase: 15B, Stage 0

## Context

Reports targeted users only. Posts and clubs must be reportable with the same categories,
deadlines and "disable first" flow (2 hours for intimate images and impersonation). Posters
are anonymous, so a report on a post must not name a person. Safety must not depend on the
clubs module, and the existing report contracts must not break.

## Decision

- **Table:** `safety.reports` gains `target_type` (`user` \| `post` \| `club`, default `user`)
  and `target_ref`.
  - Content reports have `target_id = NULL`; a check enforces the shape.
  - `context` widens to `post` and `club`, and the resolution check adds `remove`
    (migration `20261201200000_safety_report_targets`).
- **New routes,** so existing contracts are unchanged:
  - `POST /v1/reports/content`
  - `GET /v1/admin/content-reports`
  - `POST /v1/admin/content-reports/{id}/actions`

  The existing `Report` response requires a user `targetId`, so `adminListReports` and the
  priority-case panel list user reports only.

- **Categories:** `ContentReportCategory` is the user categories plus **`scam`** (owner decision
  D3; priority `priority`, 24 h; legacy reason `spam`). `ReportCategory` is unchanged.
- **The owning module acts through two pipelines,** not an api dependency:
  - `safety.contentEvidence`: the snapshot and image ids; fail closed (no owner, no report).
  - `safety.contentAction`: `disable`, `restore`, `remove`; fail closed.

  **This changes the plan:** the plan had safety depend on clubs. The pipelines need no
  dependency at all, so no cycle is possible. Safety keeps the pipeline sibling of
  `safety.reportEvidence` instead of widening its `context` enum, which `contracts:diff` would
  treat as an input change.

- **The cases flow is reused:**
  - disable-first for NCII and suspected minors
  - the SLA tick retries failed disables
  - bursts and the investigation threshold, per `(target_type, target_ref)`
  - restore, with wrongful-report standing
  - the auto-disable threshold, like the auto-hide of a profile
- **Moderator actions:** `restore` (wrongful), `hide` (keep disabled), `remove` (the owner
  deletes it; **admin only**), `dismiss` (only when nothing is disabled). All are audited.
- **No new event:** `content_report.created.v1` from the plan had no consumer, so it was not
  added.

## Consequences

- User reports behave exactly as before.
- Tests:
  - `phase15b/clubs` (Stage 2): report, disable within a minute, restore and wrongful tracking,
    on a post and on a club
  - contract fixtures for the new routes and pipelines
