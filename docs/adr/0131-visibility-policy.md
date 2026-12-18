# ADR 0131: One shared visibility policy

Status: accepted — owner approved (Phase 27 request, 2026-12-17).

## Context

Who may see whom was decided in many places: discovery's candidate SQL, filter steps and read
check, Radar's per-target filter, Search's SQL and eligibility, the events `canSee`, and the
profiles privacy decision. Each was tested on its own; nothing showed they agreed.

## Decision

1. `packages/domain/src/visibility.js` holds the policy: primitives (`mutuallyInterested`,
   `collegeAllowed`, `ownCollegeOnly`, `visibilityOf`, `radarAllows`, `searchDiscoverable`,
   `profileView`, `eventVisible`) and `decideVisibility(surface, facts)` for `deck`,
   `deck_read`, `cold_deck`, `eligible`, `radar` and `search`, which names the first rule that
   refused.
2. Modules use it through their own domain files (boundaries unchanged): discovery's college
   and preference rules, profiles' `decideView`, Radar's visibility rule, the events `canSee`,
   and a second, JS check of discoverability on Search's SQL rows.
3. SQL keeps pre-filtering for speed. Two tests guard equivalence: a table-driven matrix over
   every combination of facts (behaviour before the change pinned by hash), and a Postgres
   matrix comparing real surfaces with the policy.
4. `docs/privacy/visibility-model.md` is the user-facing description of the model and the six
   settings.

## Consequences

- No behaviour change: the matrix captured before the refactor passes unchanged after it.
- A new rule is added to the policy first; the matrix then shows every surface that disagrees.
- Known differences between surfaces (read check and cold deck skip dealbreakers; events use
  their own audience rules) are documented, not changed.
