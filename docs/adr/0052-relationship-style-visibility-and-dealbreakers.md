# 0052 — Relationship style, visibility and dealbreakers

- Status: Accepted (owner decision D3, Phase 16, Stage 1)

## Decision

**Relationship style** is sensitive. Its owner picks who can see it:

| Visibility      | Shown on cards | Published to matching (`candidates_v`)        |
| --------------- | -------------- | --------------------------------------------- |
| `profile`       | yes            | yes                                           |
| `matching_only` | no             | yes                                           |
| `hidden`        | no             | **no** (NULL, and its dealbreaker is dropped) |

Style needs a visibility; removing the style removes the visibility. The rule is enforced in
the view, not only in application code, so a later reader cannot leak a hidden style.

**Dealbreakers** are allowed only on `looking_for`, `relationship_style`, `smoking` and
`diet`, and only when the person has a real answer for that field. They are stored as the
person's own filter and never shown to anyone, including in any Phase 17 explanation.

**Diet is compared by group only** (D3): the vegetarian group (`vegetarian`, `eggetarian`,
`vegan`, `jain`) against `non_vegetarian`. `prefer_not` has no group, so it never matches or
excludes. Exact diet values are never a filter.

**Languages and home state can never be dealbreakers.** Diet, language and state can stand in
for religion, caste or community. Allowing the exact values to exclude people would let a
filter discriminate by proxy. Group-only diet is the narrowest form that still serves the
real need (a shared kitchen and food habits). Tested in
`packages/contracts/test/catalogs.test.js` (`dietGroup`, the dealbreaker field list) and in
`apps/api/test/db/profile-v2.test.js` (the view).

## Consequences

- The notice (ADR 0057) names dealbreakers and the proxy risk.
- Phase 17 must keep dealbreakers out of user-visible explanations.
