# ADR 0128: What pending profiles can do in the feed

Status: accepted — owner approved (Phase 25 request, 2026-12-12).

## Decision (F10)

- A signed-in user whose identity is active but whose profile is not yet active ("pending") can
  read the feed and highlights, save, hide (mute) and report.
- They cannot like, follow, mark "Interested", react to gossip or join events. The server checks
  this on every such endpoint and answers `PROFILE_INCOMPLETE` (409); the clients show disabled
  actions with "Complete your profile to …".
- Identity `pending_review` still gets no feed (FORBIDDEN), as before.
- "Save" (the bookmark) is its own server-side mark, separate from "Interested": table
  `clubs.post_saves (post_id, user_id, created_at)`, `POST` / `DELETE /v1/feed/posts/{id}/save`,
  `saved` on v2 items, and saved posts listed in `GET /v1/me/saved-events` together with the
  interest marks. Pending users may save; erasure deletes saves and export lists them.
- The official club can never be hidden (FORBIDDEN), for anyone.
