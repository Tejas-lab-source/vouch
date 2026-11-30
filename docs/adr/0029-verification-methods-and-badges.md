# 0029 — Verification methods and badges

- Status: Accepted (owner, Phase 15A Start Plan and approval of 2026-11-28)
- Phase: 15A, Stage 2 (Path 2 adds the `id` path in Stage 3)

## Context

Every Vouch account is a verified student, but users could not see how. The owner asked for
a visible badge on every card, a college chip, and an "only my college" preference that is off
by default.

## Decision

- **`identity.users.verification_method`**: `college_email` (Path 1) or `id_card` (Path 2 and the
  Phase 10 ID-card fallback). Backfilled in Stage 1. Exposed to other modules through identity's
  user view (`verificationMethod`).
- **Cards** (`ProfileCard`, additive and optional, so old clients and cached cards still parse):
  - `verification`: `college` ("College verified") or `id` ("ID verified")
  - `collegeShortName`: from `platform.colleges.short_name`, or derived from the name (the part
    before a comma or dash, at most 40 characters)
  - Web and mobile show the chip with the short name (the full name as a tooltip on the web)
    and a green `StatusBadge`.
- **"Only my college"** (`profiles.profiles.only_my_college`, default false; `PATCH /v1/me/profile`
  `onlyMyCollege`; a toggle in Settings → Privacy):
  - It applies both ways: when either person turned it on, both must be at the same college.
  - The candidate query filters it, and so does a `discovery.sameCollege` pipeline step.
  - Read time also checks it (`otherCollegeOnlyAmong`), so a deck built before someone turned
    it on never shows them to another college.
  - Changing it rebuilds the user's own deck (`onlyMyCollege` is a `profile.updated.v1` field).

## Consequences

- One extra indexed query per deck page (the read-time check), on the same views as before.
- Tests: `test/modules/phase15a/path1.integration.test.js` (badge, chip, both directions,
  stale deck), `test/modules/discovery/steps.test.js` (filter step).
