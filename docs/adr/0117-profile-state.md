# ADR 0117: profileState and safe hidden reasons (Phase 24)

Status: accepted — owner approved (Phase 24 single-run approval, 2026-12-12).

## Decision

`OwnProfile.profileState` is computed on the server from `missingRequirements` (the single source):

- `status`: `pending` | `active` | `hidden` | `under_review` (`under_review` for identity
  `pending_review` or a report-type hidden reason).
- `completion`: `{ percent, done, total: 9, items: [{ key, state, action }] }`, percent =
  round(done / 9 × 100). `photos` is `in_review` when approved < 2 but approved + pending ≥ 2;
  in-review photos do not count. Optional fields are listed separately and never count.
- `hidden`: `{ reason, action }` with safe codes only. Priority (first wins):
  1. `report`, `priority_report` → `under_review`, no action
  2. `verification_request` → `complete_verification`, action `verify`
  3. `graduation`, `reverification` → `reverify_student`, action `reverify`
  4. `no_cover` → `choose_cover_photo`, action `pick_cover`
  5. `profile_upgrade` → `update_profile`, action `open_hub`
     `account_deleted` is never shown (the account is gone). Report counts, reporters, moderation
     notes and internal reason strings are never exposed.
- `activatedAt`, `activationSeen`.
