# ADR 0123: Likes on club posts

Status: accepted — owner approved (Phase 25 request, 2026-12-12).

## Decision

- Table `clubs.post_likes (post_id, user_id, created_at, PRIMARY KEY (post_id, user_id))`, a
  denormalised `posts.like_count` kept by the same statement as the insert or delete.
- `POST` / `DELETE /v1/feed/posts/{id}/like` → `{liked, likeCount}`; idempotent; the post must be
  visible to me (NOT_FOUND otherwise). Rate limit `CLUB_LIKES_PER_HOUR` (240) per user,
  fail-closed. Pending profiles get `PROFILE_INCOMPLETE` (ADR 0128).
- `likeCount` and `liked` (mine) on `FeedPost` and on v2 items. No endpoint, view or event ever
  lists who liked a post (F6).
- Erasure deletes my likes (and the counts drop); export lists the posts I liked with the time.

## Consequences

Counts are public to readers of the post; likers are known only to the database.

## As built (Phase 25, 2026-12-12)

As decided: `clubs.post_likes` with a `like_count` column kept in the same transaction; `POST|DELETE /v1/feed/posts/{id}/like` answer `{liked, likeCount}` and are idempotent; rate limit `CLUB_LIKES_PER_HOUR` (default 240, minimum 10) → 429. No route lists who liked. Likes are in the account export (own likes only) and erased with the account. Clients update optimistically and roll back on error.
