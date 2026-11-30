# 0045 — The club feed: order, visibility, pagination and cache

- Status: Accepted (owner, Phase 15B Start Plan and approval of 2026-11-30; D1, D4)
- Phase: 15B, Stage 3

## Context

The Feed tab shows club posts to every student (Discover, **Feed**, Matches, Chats, Profile).
It must be fast and private, never name a poster, keep ended events out, and respect per-user
"Hide this club". There are no comments, messages or follower counts.

## Decision

- **Order:**
  1. **pinned** posts: up to `FEED_MAX_PINS` (3) for everyone plus up to 3 for my college
     (D4), shown on the first page only and nowhere else in the feed;
  2. **upcoming events**, soonest first (`starts_at`, then id), until the event ends
     (`ends_at`, or `starts_at` when there is no end);
  3. **updates**, newest first (`published_at` descending).
- **Visible to me:**
  - the post is `published`, not disabled, hidden or deleted;
  - its club is active and not disabled;
  - its audience is `all`, or `college` and it is my college;
  - I did not hide its club.
- **Filters:** kind (events or updates), category, and "my college" (my college's clubs and the
  official Vouch club).
- **Pagination:** a cursor `{ section, at, id }` (base64url), keyset on the partial indexes of
  ADR 0044. A page fills from events, then continues into updates. A page that ends exactly at
  the last event carries a cursor that starts the updates section.
- **Club pages:** upcoming, past (ended events, newest first) and updates.
- **"Interested" / Save:**
  - one row per person and post; the post keeps a count;
  - only the count is ever shown, never who;
  - `GET /v1/me/saved-events` lists my own;
  - toggles are limited to 120 per hour (fail closed).
- **"Hide this club":** a per-user mute, listed at `GET /v1/me/muted-clubs` and undone from
  the club page.
- **Cache:** each feed response is cached per viewer in Redis for `FEED_CACHE_SECONDS` (30).
  - The key carries a per-viewer version that the viewer's own interest and hide changes bump,
    so those show at once.
  - Other people's posts (and staff hides and removals) reach the feed within the cache time.
  - Without Redis the feed is read directly.
- **The flag (D1):** every feed route checks `club.feed` for the viewer; the clients show the
  tab, the club pages and the "Get club access" row only while it is on (`GET /v1/config`).
  The web routes exist regardless; their pages show "not available" while the flag is off.
- **Sharing:** a post's link is `{web}/feed/posts/{id}`. The app opens the same path through
  its scheme. Opening it checks the same visibility, so a hidden, removed or other-college-only
  post is "not available".

## Consequences

- A post appears in the feed up to 30 s after it is published, and can stay up to 30 s after a
  hide or removal.
- Pins come from the admin panels (Stage 4).
- `GET /v1/config` reports the feature through `flags["club.feed"]`. The plan's extra
  `feed`/`clubGuidelinesVersion` fields were not added: a new field on a strict response
  would break older clients. The guidelines version comes from `GET /v1/me/club-access`.
