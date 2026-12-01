# Phase 15B — Club Feed: Start Plan

Status: **plan sent, waiting for "Approved: start Phase 15B".** Nothing is built before that.

- Branch: `claude/lucid-rubin-foq2uj`, fast-forwarded to `main` = `2945e0c` (PR #12 merged).
- Baseline: the status check of 2026-11-30.
- Phase 15 stays paused for the owner's account items.
- Rules: the same as Phase 15A.
  - CI green after each stage.
  - The most secure, private and simple option, recorded in ADRs from 0040.
  - Additive contracts (`contracts:diff`) and expand-only migrations.
  - Providers behind ports with dev adapters.
  - Never merge, force-push, rewrite history or touch production. Never ask for keys.

**Goal:** a new **Feed** tab (web and mobile) where verified college clubs post events and
updates that every verified student can browse. Posting needs admin-approved **club access**.
Posters are anonymous to users and known to Vouch.

**No new dependencies and no new keys.** The feature reuses:

- media and Rekognition (`MODERATION_*`, already planned in Phase 15, B8)
- Turnstile and Resend (Phase 15A keys)
- `expo-image` (already pinned)
- `React.lazy`

---

## 1. Module design

### 1.1 The new module `clubs`

| Item                | Design                                                                                                                                               |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schema / role       | `clubs` / `vouch_clubs` (a new NOLOGIN role, in a platform migration, member of `vouch_views`)                                                       |
| Owns                | clubs, club access requests, poster grants, guideline acceptances, posts, post images, post edits, interests (saves), mutes ("hide this club"), pins |
| `dependsOn`         | `['identity', 'media']` only                                                                                                                         |
| Calls into identity | `getUser`, `verificationFacts`, `graduationOf`, `activeLegalHolds`                                                                                   |
| Calls into media    | `createUpload({ userId, purpose })`, `releaseUpload`, `photoUrl`, `privateObjects` for the sealed proof                                              |
| Registry            | one line in `apps/api/src/modules/index.js`; the registry orders it before safety and admin                                                          |

How safety and admin link to clubs **without a cycle** (ADR 0024: events or pipelines, never a
back-dependency):

- **safety gains `dependsOn: 'clubs'`.** For reports on posts and clubs it calls
  `clubs.api.setContentDisabled(target, disabled, reason)` and
  `clubs.api.contentSnapshot(target)`. This is the same shape as
  `profiles.setPhotosDisabled`.
  - clubs never calls safety.
  - Bans reach clubs as `user.banned.v1`.
  - The shared text rules live in `packages/domain`, not in safety or chat.
- **admin gains `dependsOn: 'clubs'`** for its panels, "Post as Vouch" and the lawful-export
  scope. clubs never calls admin. Staff actions pass the audit trail in, as every module does
  today.
- **Events out to notifications and identity:** both consume clubs events for push and email.
  They have no api dependency on clubs.
- **media never learns about clubs.**
  - Uploads for `post_image`, `club_logo` and `club_proof` are created by clubs through
    `media.api.createUpload`, after clubs checks the grant.
  - The public `POST /v1/media/uploads` keeps accepting only `profile_photo`.
  - Approved images come back to clubs as `photo.approved.v1` with `purpose`.

The graph stays acyclic (arrows point to what a module depends on):

```text
clubs   → identity, media
safety  → identity, media, profiles, clubs
admin   → identity, profiles, safety, clubs
(identity and media depend on nothing; nothing depends back on safety, admin or the clients)
```

### 1.2 Tables (`clubs` schema)

| Table             | Key columns                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `clubs`           | `id`, `college_id` (null only for the official **Vouch** club), `name`, `name_normalised` (unique per college), `category` (enum, 10 values), `about` ≤ 1,000, `instagram_url`/`website_url` (https), `logo_key`, `status` (`active` \| `hidden`), `official` (bool), `created_at`, `hidden_reason`                                                                                                                                                                             |
| `access_requests` | `id`, `user_id`, `club_id` or `proposed_*` (name, category, about, logo upload), `role_in_club`, `club_link`, `coordinator_enc` (sealed name and email), `proof_key` (sealed), `guidelines_version`, `status` (`pending` \| `approved` \| `rejected` \| `withdrawn`), `decision_reason`, `decided_by`, `decided_at`, `kind` (`new` \| `renewal`). One open request per user (partial unique index).                                                                             |
| `grants`          | `id`, `user_id`, `club_id`, `request_id`, `starts_at`, `expires_at` (12 months), `ended_at`, `end_reason` (`expired` \| `graduation` \| `banned` \| `deleted` \| `revoked`), `reminded_at`. At most `CLUB_MAX_POSTERS` active per club, checked under a row lock on the club.                                                                                                                                                                                                   |
| `posts`           | `id`, `club_id`, `college_id` (denormalised from the club), `author_user_id` or `author_staff_id` (exactly one), `kind` (`event` \| `update`), `body` ≤ 2,000, `links` (jsonb: url and host), `event_*` (title, `starts_at`, `ends_at`, venue, city, `registration_url`), `audience` (`all` \| `college`), `status`, `review_reason`, `published_at`, `disabled_at` (report), `hidden_at` (moderator), `deleted_at`, `purge_after`, `interest_count`, `category` (denormalised) |
| `post_images`     | `post_id`, `position` 0–5, `upload_id`, `status` (`processing` \| `approved` \| `rejected`), `key400`, `key1080`, `disabled_at`                                                                                                                                                                                                                                                                                                                                                 |
| `post_edits`      | `id`, `post_id`, `editor_user_id`/`editor_staff_id`, `snapshot` (jsonb), `at`. Append-only.                                                                                                                                                                                                                                                                                                                                                                                     |
| `interests`       | `(post_id, user_id)` PK, `created_at`                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `mutes`           | `(user_id, club_id)` PK                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `pins`            | `post_id` PK, `scope_college_id` (null means everyone), `rank` 1–3, `pinned_by`, `pinned_at`                                                                                                                                                                                                                                                                                                                                                                                    |

Post `status` values:

- `processing`: images are being checked.
- `in_review`: pre-moderation, a flagged text or image, or a flagged edit.
- `published`
- `held`: a moderator returned it with a reason; the poster can edit it.
- `rejected`

`disabled_at` (from a report), `hidden_at` (by a moderator) and `deleted_at` (by the poster or
an admin) are separate flags, so a restore never resurrects a deleted post.

The official **Vouch** club is seeded by migration with a fixed id, `official = true`,
`college_id = null` and no posters. Only staff post as it.

### 1.3 Migrations (all expand-only)

| File                                            | Change                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `migrations/platform/…_platform_clubs_role.sql` | `CREATE ROLE vouch_clubs` (idempotent), `GRANT vouch_views`; user-data export grants                                                                                                                                                                                                                       |
| `media/…_media_upload_purpose.sql`              | `media.uploads.purpose text NOT NULL DEFAULT 'profile_photo' CHECK (purpose IN (…4…))`; index `(user_id, purpose, created_at)`                                                                                                                                                                             |
| `safety/…_safety_report_targets.sql`            | `reports.target_type text NOT NULL DEFAULT 'user'` with a check (`user` \| `post` \| `club`); `target_ref uuid` (null for users); `target_id` loses NOT NULL, with a check that a `user` report has `target_id` and a `post`/`club` report has `target_ref`; index `(target_type, target_ref, created_at)` |
| `clubs/…_clubs_schema.sql`                      | the tables above, indexes (§5), grants, the Vouch club                                                                                                                                                                                                                                                     |
| `admin/…_admin_lawful_clubs_scope.sql`          | widen `lawful_requests` scope check to add `clubs` (down maps it back)                                                                                                                                                                                                                                     |

### 1.4 Contracts (new routes and optional fields only)

**User routes:**

- Reading: `GET /v1/feed`, `GET /v1/feed/posts/{id}`, `GET /v1/clubs/{id}`,
  `GET /v1/clubs/{id}/posts`, `GET /v1/clubs?college=mine` (the request picker)
- Saving and muting:
  - `POST/DELETE /v1/feed/posts/{id}/interest` and `GET /v1/me/saved-events`
  - `POST/DELETE /v1/clubs/{id}/mute` and `GET /v1/me/muted-clubs`
- Club access:
  - `POST /v1/club-access/requests` (Turnstile)
  - `POST /v1/club-access/uploads` (presigns for proof and logo)
  - `GET /v1/me/club-access` (requests, grants, expiry)
  - `POST /v1/club-access/renewals`
- Posting (grant holders):
  - `POST /v1/clubs/{id}/posts`, `PATCH /v1/clubs/{id}/posts/{postId}`,
    `DELETE /v1/clubs/{id}/posts/{postId}`
  - `POST /v1/clubs/{id}/post-uploads` (presigns `post_image`)
  - `GET /v1/me/club-posts` (my clubs' posts, with status and reason)
- Reports: `POST /v1/reports/content` with `{ targetType: 'post' | 'club', targetId,
category, note?, photoIndexes? }`. This is a **new route**; `POST /v1/reports` is unchanged.

**Admin routes:**

- Club access requests (moderator+):
  - `GET /v1/admin/club-requests`
  - `POST …/{id}/decision` (approve or reject, with a reason)
  - `GET …/{id}/proof` (sealed, logged view)
- Post review (moderator+):
  - `GET /v1/admin/post-reviews`
  - `POST /v1/admin/posts/{id}/decision` (approve, hold or reject, with a reason)
- Posts:
  - `GET /v1/admin/posts` (filter by club, college, status)
  - `POST …/{id}/hide` and `…/unhide` (moderator+)
  - `DELETE …/{id}` with a reason (admin)
  - `POST/DELETE …/{id}/pin` (admin)
  - `GET …/{id}/history`: creator and edits (admin)
- Clubs (admin):
  - `GET /v1/admin/clubs`
  - `PATCH /v1/admin/clubs/{id}`
  - `POST …/{id}/hide` and `…/unhide`
  - `POST /v1/admin/club-grants/{id}/revoke`
- Post as Vouch (admin): `POST /v1/admin/posts` (as Vouch or any club) and
  `POST /v1/admin/post-uploads`
- Content reports:
  - `GET /v1/admin/content-reports`
  - `POST /v1/admin/content-reports/{id}/actions` (dismiss, restore, hide, delete, warn)

**Why the new content-report routes:** the existing `Report` response has
`targetId: PublicUserId` required. Making it nullable would break strict clients, so content
reports get their own list and action routes. `adminListReports` keeps returning user reports
only.

**Optional fields on existing contracts:**

- `createUpload` gains `purpose` (default `profile_photo`; the public route refuses other
  values).
- `photo.uploaded/approved/rejected.v1` gain `purpose`. A missing value means `profile_photo`.
- `GET /v1/config` gains `clubGuidelinesVersion` and `feed: { enabled }`.

**Error codes (additive):**

- `CLUB_ACCESS_REQUIRED`
- `CLUB_POSTERS_FULL`
- `CLUB_REQUEST_OPEN`
- `CLUB_WRONG_COLLEGE`
- `CLUB_DAILY_LIMIT`
- `LINK_NOT_ALLOWED`
- `POST_NOT_EDITABLE`

**Pipelines:**

- `safety.contentChecks` keeps `kind: 'photo'` and gains an optional `purpose` field. Widening
  the `kind` enum might count as breaking in `contracts:diff`, so I will not touch it.
- A new pipeline, `safety.contentEvidence`, is owned by safety, with clubs contributing the
  step. It returns the post or club snapshot, or refuses `NOT_FOUND`. `safety.reportEvidence`
  is left unchanged, for the same reason. **This replaces "the evidence pipeline's context
  gains post/club" with its additive equivalent.** If `contracts:diff` accepts widening the
  enum, I widen it instead and record which in ADR 0041.

### 1.5 Events (new, v1)

| Event                                                                                                 | Producer                           | Consumers                                                                   |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------- |
| `club.access_decided.v1` `{ requestId, userId, decision, reason, at }`                                | clubs                              | notifications (push), identity (email via `sendNotice`)                     |
| `club.grant_expiring.v1` `{ grantId, userId, clubId, expiresAt }`                                     | clubs (daily tick, 30 days before) | notifications, identity                                                     |
| `club.grant_ended.v1` `{ grantId, userId, clubId, reason, at }`                                       | clubs                              | none (kept for records and analytics; no notification, by the owner's rule) |
| `club.post_moderated.v1` `{ postId, clubId, posterUserId, outcome: 'held' \| 'removed', reason, at }` | clubs                              | notifications and identity: **only the poster** is told                     |
| `content_report.created.v1` `{ reportId, targetType, targetRef, category, priority, createdAt }`      | safety                             | none at first (SLA tick and metrics read the table)                         |

**clubs consumes:**

- `user.banned.v1`, `user.deleted.v1`, `user.erasure_deferred.v1` and
  `user.graduation_changed.v1` (`lapsed`): these end grants and close open requests.
- `photo.approved.v1` and `photo.rejected.v1` with purposes `post_image` or `club_logo`.

The poster's user id travels only in internal events and is never in a client response.

### 1.6 Env vars (no secrets)

| Var                                                     | Default           | Purpose                                             |
| ------------------------------------------------------- | ----------------- | --------------------------------------------------- |
| `CLUB_MAX_POSTERS`                                      | 3                 | active posters per club                             |
| `CLUB_GRANT_MONTHS` / `CLUB_GRANT_REMINDER_DAYS`        | 12 / 30           | grant length, reminder                              |
| `CLUB_PROOF_RETENTION_DAYS`                             | 30                | proof and coordinator data after the decision       |
| `CLUB_POSTS_PER_DAY`                                    | 5                 | per club                                            |
| `CLUB_PREMOD_POSTS` / `CLUB_AUTOPUBLISH`                | 3 / true          | first posts reviewed; then publish when checks pass |
| `CLUB_REQUESTS_PER_DAY`                                 | 3                 | per user (plus 20 an hour per IP)                   |
| `CLUB_GUIDELINES_VERSION`                               | `2026-12-draft`   | the accepted version                                |
| `FEED_CACHE_SECONDS` / `FEED_MAX_PINS`                  | 30 / 3            | feed page cache, pins per scope                     |
| `FEED_SHORTENER_HOSTS` / `FEED_BLOCKED_TERMS`           | empty             | extend the lists in code (comma-separated)          |
| `MEDIA_LIMIT_POST_IMAGE` / `_CLUB_LOGO` / `_CLUB_PROOF` | 24 / 2 / 3        | open uploads per user and purpose (profile stays 6) |
| `PRIVACY_NOTICE_VERSION`                                | `2026-12-draft-2` | the new draft (no production users yet)             |

---

## 2. Stage 0 — extension points, without breaking clients

### 2.1 Media purpose

- **Database:** the column defaults to `profile_photo`, so every existing row and old client is
  `profile_photo`.
- **Limits:** the photo limit query adds `AND purpose = 'profile_photo'` (6 as now). Other
  purposes have their own limits.
- **Keys:** `profile_photo` stays on `photos/{photoKey}/…`.
  - `post_image` goes to `posts/{randomKey}/{uploadId}_{size}.webp`.
  - `club_logo` goes to `clubs/{randomKey}/{uploadId}_{size}.webp`.
  - The random key is 16 bytes; there are no user ids in keys, and EXIF is stripped (the same
    sharp pipeline).
  - The Phase 15 CDN rule must serve `posts/` and `clubs/` as well as `photos/`, recorded for
    the Phase 15 owner checklist.
- **`club_proof`** never enters the image pipeline. It is read, sealed with the PII key
  (`clubs.proof:{requestId}`) and stored under private `club-proof/…enc`. The plain upload is
  deleted, every view is logged, and it is deleted `CLUB_PROOF_RETENTION_DAYS` after the
  decision.
- **Moderation:** `post_image` and `club_logo` go through `safety.contentChecks` with
  `purpose` set.
  - The Rekognition rules are unchanged.
  - No face is never a reason to reject.
  - A face under 18 goes to review (post-image review appears in the post review panel).
  - **Post images are never face-indexed or searched** (no biometrics on third parties).
- **Profiles** ignores `photo.*` events whose `purpose` is present and not `profile_photo`.
- **Tests:** a post image never appears on a profile and doesn't count toward its 6; old
  clients without `purpose` behave as today; the existing media suite stays green.

### 2.2 Report targets

- `safety.reports` gains `target_type` and `target_ref`.
  - User reports are unchanged: `target_type = 'user'`.
  - Content reports have `target_id = NULL` and `target_ref` set to the post or club id. The
    poster is anonymous, so the report never names them; staff see the creator through the
    clubs admin history.
- **Priority:**
  - `priorityOf` and `slaDueAt` apply as today: intimate images and impersonation are NCII
    (2 h, alert at 1 h), a suspected minor is urgent, and the other priority categories have
    24 h.
  - Burst detection and eligible reporters work per target (`target_ref` index).
- **Disable first:**
  - a post: `clubs.setContentDisabled({ post, ids… })` sets `posts.disabled_at`, or a single
    `post_images.disabled_at` for `photoIndexes`
  - a club: sets the club `hidden`, so all its posts disappear
- **Restore** reverses it and marks the report wrongful, with the same reporter-standing
  steps.
- **The SLA tick** retries failed disables, and a Grafana gauge covers both target kinds.
- **Tests:** report, then disable within a minute, restore, and wrongful tracking, for a post
  and for a club. Every existing report test stays unchanged.

### 2.3 Shared text rules

- **Move:**
  - `chat/domain/scan-rules.js` (`SCAN_RULES`, `scanMessage`) and the link counting
    (`countLinks`, `linkRule`) move to `packages/domain/src/text-safety/`.
  - The chat files become re-exports, so chat code and its tests are untouched and still pass.
  - Rule ids and versions are kept, so moderator precision history continues.
- **Feed profile**, `checkFeedText(text, { shorteners, blockedTerms })`:
  - only `https://` links (an `http://`, `www.` or bare domain fails with `LINK_NOT_ALLOWED`)
  - no shorteners: a list in code (bit.ly, tinyurl.com, t.co, goo.gl, ow.ly, is.gd, buff.ly,
    cutt.ly, rebrand.ly, shorturl.at, rb.gy, tiny.cc, lnkd.in, s.id) plus
    `FEED_SHORTENER_HOSTS`
  - at most 2 links
  - every link is returned as `{ url, host }`, so clients show the domain
  - the scan rules and a versioned blocked-terms list (plus `FEED_BLOCKED_TERMS`) send the post
    to **review**, never auto-publish, and never silently edit it
- The same check covers the event registration link, club about and links, request fields and
  edits.

### 2.4 Bundle

- **Measured now:** initial JS is **181.6 KB** gzipped of the 200 KB budget.
  - `index-*.js` is 181.6 KB; React and the runtime chunks are in it.
  - FaceLiveness (299 KB) and UiKit are already separate chunks.
- **Source-map breakdown** (sizes are pre-minification, so only relative):
  - react-dom about 111, react-router about 85, query-core about 36
  - features-core about 21, virtual-core about 17 (chat only)
  - i18n about 13, engine.io and socket.io about 26
  - the web app's own pages, features and widgets about 28
- **Planned:** `React.lazy` for:
  - the owner's list (settings, verify, `/safety/help`, `/grievance`, `/appeal`, `/privacy`,
    with the privacy-notice text)
  - all new Feed, club, compose and club-access routes
  - **also (my recommendation, decision D5)** the chat route, so `@tanstack/virtual` loads only
    there; onboarding; and the socket.io client, loaded only after sign-in
- **Estimate:** about −8 to −12 KB for the owner's list alone (about 170 KB). About 145–155 KB
  with D5. The new feed adds only route stubs to the initial chunk.
- **Commitment:** below 160 KB, with the before and after numbers in the report.

### 2.5 ImageGrid

- `ui-web` gets `ImageGrid({ images: [{ src400, src1080, alt }], onOpen })`.
  - Layouts for 1, 2, 3–4 and 5–6 images: a 1-image hero, a 2-column grid, then a 3-column
    grid.
  - `loading="lazy"`, fixed aspect-ratio boxes (no layout shift), and a `+n` tile.
  - Opening an image shows a full-size view; `alt` is required.
- `ui-native` gets the same API with `expo-image` and an accessibility label per image.
- Light and dark Direction E tokens. PhotoManager is untouched.

---

## 3. Screens

### Web

- **Feed tab (`/feed`)**, the `home.tabs` slot, order: Discover, Feed, Matches, Chats,
  Profile.
  - Top: filter chips: My college / All colleges, All / Events / Updates, Category (select),
    City (select). The defaults are My college and All.
  - Then the pinned strip: up to 3 cards with a pin badge.
  - Then "Upcoming events", ordered by start, then "Updates", newest first.
  - Infinite scroll with a "Load more" fallback.
- **Post card:**
  - a header with the club logo, club name, college chip and category chip (no person)
  - for events, a date and time block, venue and city
  - the body, clamped with "More", and link hosts shown after each link
  - the ImageGrid
  - footer: the Interested button with its count, then a menu (Share, Hide this club, Report
    post, Report club)
  - an event with a registration link shows a line: "Vouch does not organise or check events.
    Never pay anyone you don't know."
- **Post page (`/feed/p/:id`):** the card in full. Signed out, the sign-in page is shown, never
  the post.
- **Club page (`/clubs/:id`):** logo, name, college, category, about, Instagram and website
  with their domains, Hide this club, Report club; then Upcoming, Past and Updates.
- **Account (`/settings`), new rows through `settings.rows`:**
  - **Get club access** goes to `/settings/club-access`, which shows a status card for each
    state: no request; pending; approved (with the reason, the clubs, the expiry, and Renew
    30 days before); rejected (with the reason and "Request again").
  - **Saved events** (`/settings/saved`) and **Hidden clubs** (with unhide).
- **Request form (`/settings/club-access/new`):**
  - Step 1: pick a club of my college, or "Propose a new club" (name, category, about,
    logo).
  - Step 2: my role, the club's Instagram or website, the faculty coordinator's name and email,
    an optional proof photo (ID card of the club, a poster or a letter).
  - Step 3: the guidelines, as a scrollable panel with a checkbox naming the version; then
    Turnstile and Send.
- **Poster tools (grant holders):**
  - "Post for <club>" opens the composer (`/clubs/:id/compose`):
    - text with a counter, live link-host chips and warnings
    - an ImageGrid with "Add photos", up to 6
    - an "This is an event" switch with title, start, end, venue, city, registration link
    - audience: All colleges or Our college only
    - Publish, after which a result banner says "Published" or "In review: …"
  - "Our club's posts" lists status chips, the reason, Edit and Delete.

### Mobile

The same screens with Expo Router:

- `routes/(tabs)/feed.jsx`
- `routes/feed/[id].jsx`
- `routes/clubs/[id].jsx` and `routes/clubs/[id]/compose.jsx`
- `routes/settings/club-access.jsx`, `…/club-access-new.jsx`, `…/saved.jsx`,
  `…/hidden-clubs.jsx`

Menus are Sheets. Share uses the system share sheet with the web URL. A `vouch://feed/p/{id}`
deep link opens the post. Universal links need the domain (A1, Phase 15).

Notification taps route to `settings/club-access` (decisions, renewal) or to the post (held or
removed, shown to its poster with the reason).

### Admin (manifest `admin.panels`)

1. **Club access requests:**
   - columns: asked, college, club (or "new: name"), role, link, coordinator (decrypted on
     view, logged), proof ("Show", sealed and logged)
   - actions: Approve and Reject, each needing a reason the user will see
2. **Post review:**
   - pre-moderation, flagged text (which rule) and images in review
   - shows the post card as users would see it
   - actions: Approve, Hold (with a reason), Reject (with a reason)
3. **Posts:**
   - filters by club, college and status
   - actions: Hide and Unhide (moderator+); Delete with a reason, Pin, Unpin and History
     (creator and edits) (admin)
4. **Clubs:** Edit, Hide and Unhide, a poster list (admin only) and Revoke grant (admin).
5. **Content reports:** the priority-case columns for posts and clubs, with Restore, Hide,
   Delete and Dismiss.
6. **Post as Vouch:** a custom admin feature (like the lawful-request feature) reusing the
   composer form.

An alert banner names NCII and minor cases at the top, as in the 15A pattern.

---

## 4. Moderation flow and risks

```text
request ─► staff review (proof, link, coordinator) ─► grant (12 months)
post ─► text profile ─┬─ flagged ─────────────► in_review ─► approve / hold / reject
                      └─ clean ─► images ─► contentChecks ─┬─ review ─► in_review
                                                           ├─ reject ─► rejected (+ reason)
                                                           └─ approve ─► first 3 posts? in_review
                                                                          else published
published ─► report ─► NCII/impersonation: disable at once (2 h) ─► restore or remove
```

| Risk                                                   | Mitigations                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Fake clubs**                                         | Only students of that college; staff approval with the club's public link, a coordinator and optional proof; one club per normalised name per college; a new-club proposal shows the most similar existing names to the moderator; first 3 posts reviewed; Report club leads to an impersonation disable-first; admin hide |
| **Spam**                                               | 5 posts per club a day; 3 posters per club; at most 2 https links with no shorteners; Turnstile and limits on requests; interest toggles rate-limited; per-user "Hide this club"; no comments, no messages                                                                                                                 |
| **Event scams** (fake registration fees)               | https-only links with the domain shown; the `money_request` rule sends posts to review; the card warning; a report category; the guideline "no paid promotion without approval"; decision D3 adds a `scam` category                                                                                                        |
| **Photos of people without consent**                   | The guideline and its acceptance; any viewer can Report post with intimate image or impersonation ("these are my photos"), which disables at once; under-18 faces go to review; **post images are never face-indexed**; the grievance form accepts post links (D9)                                                         |
| **Impersonating a club**                               | Unique names per college; official clubs only through staff; Report club as impersonation hides it at once; admins revoke grants and hide clubs                                                                                                                                                                            |
| **Poster anonymity abused** (harassment through posts) | Staff see the creator and the edit history; reports and bans end grants at once (`user.banned.v1`); every post is retained hidden for `LEGAL_RETENTION_DAYS` after deletion                                                                                                                                                |
| **Leaking a poster's identity**                        | Responses are built from a club-only view model; a test walks every feed, club and post response for user ids, public ids, names and photo URLs; image keys hold no ids; co-posters don't see each other (D7); interest lists are never exposed, only counts                                                               |

---

## 5. Bundle, queries and load

**Bundle:** see section 2.4. The plan is 181.6 KB now and below 160 KB after Stage 0 (an
estimate; the report shows the measured numbers).

### Feed query

The cursor is `{ section, key, id }`, base64url, using `PageQuery`. The page starts from the
first unfinished section:

1. **Pinned:** up to 3 rows from `pins` (scope: everyone or the viewer's college), joined to
   visible posts.
2. **Upcoming events:**
   - `kind = 'event'`, `status = 'published'`, not disabled, hidden or deleted,
     `ends_at > now`
   - visible to the viewer: `audience = 'all'` or the viewer's college, and the club is not
     muted
   - ordered by `(starts_at, id)`
3. **Updates:** the same visibility with `kind = 'update'`, ordered by `(published_at DESC, id)`.

Partial indexes, all `WHERE status = 'published' AND disabled_at IS NULL AND hidden_at IS NULL
AND deleted_at IS NULL`:

- `posts_events_college (college_id, starts_at, id) WHERE kind='event'`
- `posts_events_all (starts_at, id) WHERE kind='event' AND audience='all'`
- `posts_updates_college (college_id, published_at DESC, id DESC) WHERE kind='update'`
- `posts_updates_all (published_at DESC, id DESC) WHERE kind='update' AND audience='all'`
- `posts_club (club_id, published_at DESC)`
- `posts_purge (purge_after) WHERE deleted_at IS NOT NULL`

Category and city filters use the denormalised columns. They are filtered inside the index scan
range; at beta volumes no extra index is needed (measured in Stage 3).

**Cache and counts:**

- Redis caches a page for `FEED_CACHE_SECONDS` per `(college, filters, cursor)`, without
  per-user data. Mutes and "my interest" are applied after the cache.
- Writes invalidate by club and college keys.
- Interest counts are a denormalised `interest_count`, updated in the same transaction as the
  toggle.

**Load:**

- Beta (one campus, about 2,000 students, about 30 clubs):
  - about 6,000 feed requests a day, at most 2–3 a second at peak
  - about 400 posts a month
- Launch design (20k users, about 300 clubs):
  - at most about 20 feed requests a second at peak, mostly served from cache
  - about 4,000 posts a month
- Both are far below the Phase 14 load test, which held 47 requests a second on the beta plan.
  Stage 5 adds a k6 feed scenario.

---

## 6. Cost

| Item                                                                                                                                | Beta (30 clubs, about 400 posts, 800 images a month)     | 20k users (300 clubs, about 8,000 images a month)   |
| ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------- |
| Rekognition moderation (labels and faces, 2 calls per image, about US$1 per 1,000 calls; Mumbai rate still to confirm, Phase 15 B8) | about US$1.6 a month                                     | about US$16 a month                                 |
| R2 storage (about 180 KB per image for two WebP sizes; logos tiny; proofs deleted after 30 days)                                    | about 0.15 GB a month added, inside R2's 10 GB free tier | about 1.5 GB a month, about US$0.02 per added month |
| CDN egress (Cloudflare, R2)                                                                                                         | US$0                                                     | US$0                                                |
| Database, Redis                                                                                                                     | inside current plans                                     | inside current plans                                |

---

## 7. Legal and technical risks, with recommendations

### Legal (for the lawyer; not legal advice)

1. **Faculty coordinator data is a third party's personal data.**
   - Collected for one purpose (to verify the club), sealed with the PII key, shown only to
     staff (logged), and deleted with the proof `CLUB_PROOF_RETENTION_DAYS` after the decision.
   - The privacy notice must cover it. Lawyer to confirm.
2. **Intermediary duties (IT Rules 2021):** posts are user content. The existing grievance
   (24 h acknowledgement, 7 days), takedown (3 h) and NCII (2 h) flows apply to posts and clubs.
3. **Restricted content** (alcohol, gambling, political campaigning, paid promotion): this is
   enforced by the guidelines and reports, not filters. The blocked-terms list sends obvious
   cases to review.
4. **Events:** the card warning, plus a guideline that Vouch doesn't organise or check events.
   It limits the impression that Vouch endorses them.
5. **Synthetic or edited images:** extend `docs/legal/sgi-note.md` to posts. A report category
   covers misuse.
6. **No terms of service yet (C3).** **Recommendation:** ship behind a feature flag
   `clubFeed`, on in development and staging, **off in production** until C3 and the lawyer's
   review of the guidelines and notice. (D1)

### Technical

1. **Report targets without a user:** handled by the new content-report routes and nullable
   `target_id`. Existing queries add `target_type = 'user'` where they assume a user.
2. **Disable-first across modules:** safety calls clubs synchronously, as it does profiles. A
   failed call is retried by the SLA tick and counted by the gauge.
3. **Grant revocation lag:** posting re-checks live state on every write (user active,
   graduation not lapsed, grant active), so a delayed event can't let a banned poster post.
4. **Staff authors:** `author_staff_id` is never exposed. The audit entry records the staff
   action.

### ADRs I expect to write

- 0040 media purposes and keys
- 0041 report targets and content reports
- 0042 shared text rules and the feed profile
- 0043 the clubs module, access requests and grants
- 0044 posts, moderation and poster anonymity
- 0045 feed query, cache and pagination
- 0046 club guidelines and notice `2026-12-draft-2`
- 0047 route splitting and the bundle

### Stages (all in one run after approval, CI green after each)

0. Extension points: media purpose, report targets, text rules, bundle splitting, ImageGrid.
1. The clubs module: requests, grants, ends, proof, admin-approved access.
2. Posts: checks, pre-moderation, edits, privacy, archive, retention, the lawful scope.
3. The feed API and the web and mobile clients.
4. Admin panels and Post as Vouch.
5. Guidelines, notice, hardening:
   - authz matrix and abuse tests
   - mutation additions
   - a clean clone
   - e2e: request, approve, post, appears in the feed, report, disabled
   - a k6 feed scenario
   - screenshots
   - the report, checklist and PR "Phase 15B — Club Feed"

---

## 8. Decisions I need from you

| #   | Question                                                                                                                                 | My recommendation                                                            |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| D1  | A `clubFeed` feature flag, off in production until the terms (C3) and lawyer review?                                                     | **Yes**                                                                      |
| D2  | Faculty coordinator: verified by staff by hand, with **no automatic email** from Vouch to the coordinator in this phase?                 | **Yes** (an automatic email contacts a third party and needs the domain, A1) |
| D3  | Add a report category `scam` (additive) for fake events and fees?                                                                        | **Yes** (2-hour rules unchanged; priority `priority`, 24 h)                  |
| D4  | Pins: up to 3 global pins, plus up to 3 per college (a college pin shows only to that college)?                                          | **Yes**; pins are admin-only                                                 |
| D5  | Beyond your list, also lazy-load the chat route, onboarding and the socket.io client (after sign-in) to get well below 181.6 KB?         | **Yes**                                                                      |
| D6  | `club_proof`: images only (JPEG, PNG, WebP; no PDF), sealed, and **not** sent to Rekognition (private, staff-only)?                      | **Yes**                                                                      |
| D7  | Co-posters of the same club are anonymous to each other too (each sees only the club's posts)?                                           | **Yes**                                                                      |
| D8  | An edit that fails the checks hides the post until review (rather than keeping the old text live)?                                       | **Yes** (simplest, and the safest)                                           |
| D9  | The public grievance form also accepts a post or club link (additive)?                                                                   | **Yes**                                                                      |
| D10 | Privacy notice `2026-12-draft-2` becomes the default version (no production users yet; existing beta consents re-asked at next sign-in)? | **Yes**, marked for lawyer review                                            |

STOP: waiting for "Approved: start Phase 15B" and your answers to D1–D10. Defaults: my
recommendations, if you approve without answering.
