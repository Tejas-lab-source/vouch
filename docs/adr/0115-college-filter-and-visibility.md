# ADR 0115: College filter (viewer) vs. college visibility (owner) (Phase 24)

Status: accepted — owner approved (Phase 24 single-run approval, 2026-12-12).

## Context

`only_my_college` meant both "show me only my college" and "show me only to my college", applied
bilaterally. A Discover filter that can be turned off automatically must not relax the owner's
privacy choice.

## Decision

- Two columns, both `text NOT NULL DEFAULT 'all_colleges'` CHECK in (`my_college`, `all_colleges`):
  `college_filter` (who I want to see) and `college_visibility` (who may see me).
- **Backfill** in the same migration: `only_my_college = true` → both `my_college`; otherwise both
  `all_colleges`. Behaviour is identical for every existing user.
- Rule, at build and serve time (candidate SQL, `readCheck`, `eligibleAmong`,
  `otherCollegeOnlyAmong`, cold deck, `filters/same-college.js`):
  `(V.effective_filter = 'all_colleges' OR same college) AND (c.college_visibility = 'all_colleges' OR same college)`.
- **D14:** `V.college_visibility = 'my_college'` locks V's effective filter to `my_college` and
  disallows cluster switching (`DISCOVERY_FILTER_LOCKED`). This keeps visibility symmetric for
  people who chose privacy.
- `my_college` is rejected outside the home cluster (`COLLEGE_FILTER_NOT_AVAILABLE`); leaving home
  turns it off automatically (`autoChanged: ['collegeFilter']`); returning home does not turn it
  back on.
- Legacy `PATCH /v1/me/profile {onlyMyCollege}` writes both columns; `only_my_college` is kept in
  sync (`= college_visibility = 'my_college'`) and is deprecated (removal in a later phase).
- The data split and the new rules ship without a flag. The Discover filter UI is behind
  `discovery.college_filter.v1`.
