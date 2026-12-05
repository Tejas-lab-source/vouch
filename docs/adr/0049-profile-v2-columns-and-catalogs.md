# 0049 — Profile v2 columns and versioned catalogs

- Status: Accepted (owner, Phase 16 approval of 2026-12-05, decisions D2 and D7)
- Phase: 16, Stage 1

## Context

Recommendations (Phase 17) need structured profile answers. Free text cannot be matched fairly
or safely, so every matching field must be a closed choice.

## Decision

- **Typed columns on `profiles.profiles`** for everything matching will read: `looking_for`,
  `relationship_style` (+ `_visibility`), `interests smallint[]`, `drinking`, `smoking`,
  `workout`, `diet`, `languages smallint[]`, `home_state`, `height_cm`, `course`,
  `dealbreakers text[]`, `onboarding_step`, `onboarding_completed_at`. All nullable or with a
  default (expand-only). CHECK constraints guard the enums and array sizes.
- **Catalogs live in `@vouch/contracts`** (`catalogs/profile.js`), with a `PROFILE_CATALOG_VERSION`
  that clients cache. Ids are numbers (or ISO 3166-2:IN codes for states) and are **never
  reused**. A removed entry is marked `retired`: requests refuse it, old rows stay valid.
  Catalog ids are checked by the use case, not by the database, so retiring an id never
  invalidates a stored row.
- **Interests**: 104 tags in 11 groups (id = group × 100 + n). Group 11 "Pets and everyday"
  (Dogs, Cats, Plants, Thrifting) was added by owner decision D7. 3–10 per profile.
- **Labels are i18n** (`@vouch/i18n` `catalogLabel`, `enumLabel`). Hindi covers only the short
  enums and the visibility explanations (D2); interests, prompts and courses stay English.
  Hindi is marked for native review. A test fails if a catalog id has no label.
- **Course and home state are choices, never free text.** `GET /v1/catalogs/profile` serves
  the catalog (cacheable, versioned).
- Height is optional, 130–220 cm, and is never used to filter in this phase.

## Consequences

- Adding an interest is a contract change plus a label, and bumps the catalog version.
- The published view `profiles.candidates_v` gains the matching columns (see ADR 0052 for the
  relationship-style rule). Nothing in Phase 16 reads them for ranking (D4: no deck rebuilds).
