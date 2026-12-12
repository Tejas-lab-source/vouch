# ADR 0120: Deck rebuild triggers (Phase 24)

Status: accepted — owner approved (Phase 24 single-run approval, 2026-12-12).

## Context

`docs/recommendations/DESIGN.md` said every edit rebuilds the deck; the code rebuilt only on
gender, interestedIn, ageRange, status, photos and onlyMyCollege. `dealbreakers` (a hard filter)
and `lookingFor` changes waited up to a day.

## Decision

- Eligibility-level (priority `eligibility_changed`): add `lookingFor`, `dealbreakers`,
  `discoveryCluster`, `collegeFilter`, `collegeVisibility`.
- Low priority, coalesced: `interests`, `lifestyle`, `languages`, `relationshipStyle` queue a
  `profile_tuned` build delayed by `DISCOVERY_REBUILD_DEBOUNCE_SECONDS` (default 30) with the same
  job id, so a burst of hub edits produces one build.
- Scorers, weights, ranker and arrangement are unchanged.
