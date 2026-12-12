# ADR 0124: Following clubs

Status: accepted — owner approved (Phase 25 request, 2026-12-12).

## Decision

- Table `clubs.follows (club_id, user_id, created_at, PRIMARY KEY (club_id, user_id))`.
- `POST` / `DELETE /v1/clubs/{id}/follow` → `{following, followerCount}`, `GET /v1/me/followed-clubs`
  (paged `ClubSummary`). The club must be visible. Same toggle rate limit as interest and mute.
  Pending profiles get `PROFILE_INCOMPLETE`.
- `following` and `followerCount` on the club page (`GET /v1/clubs/{id}`) and `following` on v2
  items. Followers are never listed.
- Following removes a mute of that club; muting removes the follow (one transaction).
- Followed clubs rank higher in For You (ADR 0122) and first in the club stories.
- Suggestions ("Clubs to follow") exclude clubs I follow or muted, the official club and demo
  clubs (`clubs.demo`, set by the demo script and backfilled).
- Erasure deletes my follows; export lists the clubs I follow.
