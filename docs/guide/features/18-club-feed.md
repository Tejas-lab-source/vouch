# Feature 18 · Club feed

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

The Feed tab shows posts from student clubs: events ("Hackathon on Saturday") and updates. Members
can like, save, mark "Interested" and hide a club. Posts by new posters are checked by staff
before anyone sees them. The newer **feed v2** mixes club posts, student events and gossip into
tabs, with "Today" and "This weekend" highlights.

## 2. Status and flag

**Status: Built but switched off.** Code defaults (`apps/api/src/platform/flag-registry.js`):

| Flag        | Env default             | Effect when off                                                  |
| ----------- | ----------------------- | ---------------------------------------------------------------- |
| `club.feed` | `FEED_ENABLED` false    | Every feed call returns `FEATURE_DISABLED`                       |
| `feed.v2`   | `FEED_V2_ENABLED` false | Only the first feed design (`GET /v1/feed`)                      |
| `clubs.v1`  | `CLUBS_ENABLED` false   | Older club categories, no club pages ([feature 19](19-clubs.md)) |

The env comment says staff can turn `club.feed` on for chosen test accounts with a `users` rule,
without a redeploy (`docs/runbooks/club-feed.md`). Other settings: `FEED_CACHE_SECONDS` 30,
`FEED_MAX_PINS` 3, `CLUB_POSTS_PER_DAY` 5, `CLUB_PREMOD_POSTS` 3, `CLUB_AUTOPUBLISH` true and
`CLUB_LIKES_PER_HOUR` 240. I cannot see the production Admin flags; these are the code defaults
only.

## 3. What the user sees

1. On the Feed tab (`FeedPage`, or `FeedV2Page` with v2) they see pinned posts first, then events
   by date, then updates.
2. Each post (`PostCard` in `apps/web/src/widgets/club-post/PostCard.jsx`) shows the club, text, photos and event details,
   with ♥ like, save, "Interested" (events) and a menu to report or mute the club.
3. Saved posts are on the Saved page (`SavedPage`). Tapping a post opens `PostPage`.
4. With v2: tabs "For you", "Clubs", "Events" and "Gossip", and a highlights strip
   (`StoryOverlay`).
5. A club poster sees their post as "In review" until staff approve it, and gets an email when it
   is rejected or held.

## 4. Sequence diagrams

### Reading the feed

```mermaid
sequenceDiagram
  autonumber
  participant W as Web (FeedPage)
  participant A as API clubs
  participant R as Redis
  participant P as Postgres
  W->>A: GET /v1/feed?scope=college
  A->>A: viewer: active user, club.feed flag
  A->>R: cached page? clubs:feed:{uid}:{version}:{key}
  alt not cached
    A->>P: pinned, events, updates (my college, not muted, not hidden)
    A->>R: store for 30 s
  end
  A-->>W: items + nextCursor
```

### A post going live

```mermaid
sequenceDiagram
  autonumber
  participant C as Club poster
  participant A as API clubs
  participant M as media + safety
  participant S as Staff
  participant N as notifications / identity
  C->>A: POST /v1/clubs/{id}/posts
  A->>A: text check, photo check, daily limit
  A->>A: decideStatus (processing, in_review or published)
  M-->>A: photo.approved.v1 (onClubImage, onImage)
  S->>A: approve / hold / reject (decidePost)
  A->>N: club.post_moderated.v1 (email to poster)
  A->>N: club.post_notified.v1 (push to followers)
```

## 5. Full code flow

### Reading

1. **Web:** `FeedPage` uses `useClubFeedEnabled` and `useFeed` (`packages/features-core/src/clubs/index.js`).
   With v2, `FeedV2Page` uses `useFeedV2Enabled`, `useFeedTabs`, `useFeedV2` and
   `useFeedHighlights` (`packages/features-core/src/clubs/feed-v2.js`).
2. **The gate:** every feed use case starts with `viewer(ctx)`
   (`apps/api/src/modules/clubs/application/common.js`): the user must be active (`FORBIDDEN`) and
   `club.feed` must be on for them (`FEATURE_DISABLED`). The flag can target a user, a public id or
   a college.
3. **`GET /v1/feed` → `clubs.getFeed`** (`apps/api/src/modules/clubs/application/feed.js`):
   - `cached(me.id, key, load)` stores each page in Redis for `FEED_CACHE_SECONDS` (30). The key
     has a per-user version (`clubs:feed:v:{uid}`). Muting a club raises the version, so old pages
     are never served again.
   - `load`: pinned posts on the first page only (`stores.feed.pinned`, up to 3 per scope), then
     events in date order (`stores.feed.events`), then updates (`stores.feed.updates`). Ended
     events (`eventEnded` in `apps/api/src/modules/clubs/domain/rules.js`) drop out. Muted clubs
     and hidden posts are excluded. `scope: college` keeps only your college.
   - A cursor (`decodeFeedCursor`) says which section and where. A bad cursor → `VALIDATION_FAILED`.
4. **`GET /v1/feed/v2` → `clubs.getFeedV2`** (`apps/api/src/modules/clubs/application/feed-v2.js`):
   also needs `feed.v2` (`requireFeedV2`). The tab `gossip` calls the gossip module
   ([feature 22](22-gossip.md)). `events` lists student events ([feature 21](21-events.md)).
   `for_you` and `clubs` call `mixed`, which scores club posts (`clubScore`, with
   `FOLLOWED_CLUB_BOOST` for clubs you follow) and event closeness (`proximity`), then merges the
   sources with `mixPage` (`apps/api/src/modules/clubs/domain/feed-mix.js`).
5. **`GET /v1/feed/highlights` → `clubs.getFeedHighlights`:** "today" and "this weekend" in
   India time (`istWindows`), plus suggestions.
6. **Reactions:** `POST`/`DELETE /v1/feed/posts/{id}/like` (`clubs.likePost`,
   `clubs:likes:user:{uid}` 240 an hour), `/save` (`clubs.savePost`) and `/interest`
   (`clubs.markInterested`, `clubs:toggles:user:{uid}` 120 an hour). Likes and "Interested" need an
   active profile (`requireActiveProfile` → `PROFILE_INCOMPLETE`). `GET /v1/me/saved-events` lists
   saved events. The web hooks are `useLikePost`, `useSavePost` and `useInterest`.

### Posting and moderation

7. **Create:** a club poster ([feature 19](19-clubs.md)) calls `POST /v1/clubs/{id}/posts` →
   `clubs.createClubPost` (`apps/api/src/modules/clubs/application/posts.js`):
   - `limitWrites` (`clubs:posts:user:{uid}` 30 an hour) and `poster` (needs a club grant →
     `CLUB_ACCESS_REQUIRED`).
   - `checkText` (`apps/api/src/modules/clubs/application/posts.js`) → `checkFeedText` /
     `checkFeedLink` (`packages/domain/src/text-safety.js`):
     blocked link hosts → `LINK_NOT_ALLOWED`; risky words mark the post for review.
   - `checkUploads`: each photo must be uploaded first (`UPLOAD_NOT_UPLOADED`), with media purpose
     `post_image` ([feature 10](10-photos-and-moderation.md)).
   - In a transaction: lock the club, count today's posts (`CLUB_DAILY_LIMIT` above 5).
   - `decideStatus` → `postStatusAfterChecks` (`domain/rules.js`): a rejected photo → `rejected`.
     Text or a photo to review → `in_review`. Photos still processing → `processing`. A poster with
     fewer than `CLUB_PREMOD_POSTS` (3) published posts → `in_review` (reason `first_posts`).
     Otherwise `published`.
   - Insert into `clubs.posts`, `clubs.post_images` and `clubs.post_edits` (the edit history).
   - `tellFollowers` emits **`club.post_notified.v1`** in batches when the post is published.
8. **Photos finish:** `photo.approved.v1` / `photo.rejected.v1` → clubs `onClubImage`
   (`apps/api/src/modules/clubs/application/consumers.js`) → `onImage` in `posts.js`, which runs
   `decideStatus` again for posts that were `processing`.
9. **Staff decide:** the admin console calls `decidePost` (`posts.js`) for
   `POST /v1/admin/posts/{id}/decision` with `approve`, `hold` or `reject`. It saves the status,
   tells followers (on approve) or the poster (`club.post_moderated.v1`), and writes an audit
   entry (`recordAudit`, action `club.post_approved` and so on). Other admin routes pin, hide,
   remove and view the history of posts, and `POST /v1/admin/posts` posts "as Vouch".
10. **Listeners:** notifications sends pushes for `club.post_notified.v1` and
    `club.post_moderated.v1`. Identity `clubNotice` (`apps/api/src/modules/identity/manifest.js`)
    sends the poster an email.
11. **Nightly:** `clubs.tick` (`31 3 * * *`, built in `apps/api/src/modules/clubs/adapters/wiring.js`)
    runs `accessTick` (grant reminders and ends), `purgeTick` (old deleted posts), `reconcileTick`
    and `releaseUnusedPageImages`.

## 6. Data flow with fake examples

`GET /v1/feed?scope=college&limit=10`. The answer (shortened):

```json
{
  "items": [
    {
      "postId": "p-1…",
      "kind": "event",
      "club": { "id": "c-1…", "name": "FakeTech Coding Club" },
      "body": "Hackathon this Saturday!",
      "event": { "title": "Hack Night", "startsAt": "2027-01-02T10:00:00.000Z", "venue": "Lab 3" },
      "likeCount": 12,
      "liked": false,
      "saved": false
    }
  ],
  "nextCursor": "eyJzZWN0aW9uIjoiZXZlbnRzIi…"
}
```

## 7. Tables and Redis keys

`clubs.posts`, `clubs.post_images`, `clubs.post_edits`, `clubs.post_likes`, `clubs.post_saves`,
`clubs.interests`, `clubs.mutes`, `clubs.pins`, `clubs.follows`, `clubs.approved_images`,
`clubs.clubs` and `admin.audit_log`. Redis: `clubs:feed:{uid}:{version}:{key}` (30 s),
`clubs:feed:v:{uid}`, and the rate-limit keys `clubs:likes:user:*`, `clubs:toggles:user:*` and
`clubs:posts:user:*`.

## 8. External services

The photo checker of [feature 10](10-photos-and-moderation.md), file storage for photos, Expo push
and the email provider (poster notices).

## 9. Security checks and limits

- Only active, signed-in users, and only with the flag on.
- New posters' first 3 posts are checked by a person. Risky text and photos are always checked.
- Link hosts are checked (no URL shorteners).
- Rate limits on likes, toggles and posts. 5 posts per club per day.
- Staff decisions are audited.

## 10. What can go wrong

| Problem            | Code                 | User sees                                               |
| ------------------ | -------------------- | ------------------------------------------------------- |
| Flag off           | `FEATURE_DISABLED`   | No Feed tab                                             |
| Profile not active | `PROFILE_INCOMPLETE` | Like and "Interested" ask you to finish your profile    |
| Bad link           | `LINK_NOT_ALLOWED`   | The post form shows the error                           |
| Too many posts     | `CLUB_DAILY_LIMIT`   | "Try again tomorrow"                                    |
| Photo rejected     | —                    | The post becomes rejected, and the poster gets an email |

## 11. Tests that cover it

- `apps/api/test/modules/phase15b/club-feed.integration.test.js`, `club-posts.integration.test.js`,
  `club-admin.integration.test.js` and `club-rules.test.js`.
- `apps/api/test/modules/phase25/feed-v2.integration.test.js` and `feed-mix.test.js`.
- `packages/features-core/test/feed-v2.test.jsx`, `apps/web/e2e/club-feed.spec.js` and
  `apps/web/e2e/feed-v2.spec.js`.

## 12. Summary

1. The feed shows club events and updates. Off by default (`club.feed`).
2. Pages are cached per user for 30 seconds, with a version that changes when you mute a club.
3. New posts pass text, link and photo checks, and new posters are pre-moderated.
4. Staff approve, hold or reject posts, and every decision is audited.
5. Feed v2 mixes clubs, events and gossip into tabs (off by default).
