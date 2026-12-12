# ADR 0116: Pending-user access model (Phase 24)

Status: accepted — owner approved (Phase 24 single-run approval, 2026-12-12).

## Decision

- A profile that is not `active` ("pending") may use: Discover (a "Complete your profile" screen,
  no cards), Profile, the completion hub, Settings and the Club Feed (read-only). Clients gate per
  tab instead of the old all-or-nothing onboarding gate (behind `onboarding.v2`).
- Server-enforced refusals (`PROFILE_INCOMPLETE`) for non-active profiles: deck cards, swipes,
  Search (people and likes), Radar (session, nearby, wave), Gossip posting and reacting, joining
  Events. These gates are on regardless of flags.
- **D7:** ID-card `pending_review` accounts stay limited to `PENDING_REVIEW_ROUTES`.
- **D16:** an active profile that falls back to pending keeps its matches and chats (chat never
  required an active profile); it only loses swiping and deck presence until fixed.
- Old clients with the onboarding gate keep working (stricter).
