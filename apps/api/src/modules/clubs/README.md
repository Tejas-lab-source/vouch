# clubs

Phase 15B (ADR 0045 and around): club access requests and grants, club posts (updates, events,
announcements) with pre-moderation, the club feed (`GET /v1/feed`), club pages, Interested,
"Hide this club" and reports. Phase 25 (ADRs 0122–0128) adds likes, saves, follows, the unified
feed v2 and the highlights, behind the flag `feed.v2` (off by default).

- **Privacy:** a post shows the club, never the student who posted it. Likes and follows are
  counts only: no route returns who liked or follows. Event posts carry a venue line, never a
  private address. Links always show their domain.
- **Public API (`api.js`):** used by admin (decisions, Post as Vouch), safety (reports) and the
  account export/erasure paths.
- **Feed v1 (`application/feed.js`):** pinned, upcoming events, updates; per-viewer Redis cache
  (`FEED_CACHE_SECONDS`) with a per-viewer version bumped by the viewer's own actions.
- **Feed v2 (`application/feed-v2.js`, rules in `domain/feed-mix.js`):** `GET /v1/feed/v2`
  (tabs `for_you`, `events`, `clubs`, `gossip`; one composite cursor) mixes ranked club posts,
  student events (`events.feedPage`, area and city only) and gossip (`gossip.feedItems`, no
  author). `GET /v1/feed/highlights`: stories (today, this weekend, clubs that posted in the last
  24 h with followed first, tea of the day), happening today, clubs to follow, trending tea.
  Demo clubs (`clubs.demo`) are never suggested, trending or a story.
- **Likes / saves / follows:** `POST|DELETE /v1/feed/posts/{id}/like` (rate limit
  `CLUB_LIKES_PER_HOUR`), `/save`, `POST|DELETE /v1/clubs/{id}/follow`, `GET /v1/me/followed-clubs`.
  Hiding a club removes the follow; an official club cannot be hidden. All three are in the
  account export and are erased with the account.
- **Pending profiles (ADR 0128):** like, follow and Interested answer `409 PROFILE_INCOMPLETE`
  (`common.requireActiveProfile`); reading, saving, hiding and reporting stay open.
- **Tables owned:** schema `clubs` (see `migrations/`): clubs, grants, requests, posts, images,
  interests, mutes, post_likes, post_saves, follows, reports.
- **Tests:** `apps/api/test/modules/phase15b/`, `apps/api/test/modules/phase25/`.
- **Operations:** `docs/runbooks/club-feed.md`, `docs/runbooks/feed.md` (feed v2).
