# Phase 26 audit — College Hub + College Clubs

Read-only audit of `origin/main` at `516afee` (2026-12-13), written before any Phase 26 code.
The owner's request was written as "Phase 25"; Phase 25 is the feed redesign, so this work is
Phase 26 (owner decision, 2026-12-13).

## Owner decisions already taken (2026-12-13)

| #   | Question           | Decision                                                                                                                   |
| --- | ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| O1  | Audit file missing | Claude writes this audit first.                                                                                            |
| O2  | Phase number       | Phase 26; Phase 25 (feed redesign) approved complete.                                                                      |
| O3  | Colours            | Keep the night theme (pink `#DB2777`, gold `#FFC447`, `#1A0F35`, Poppins + Inter). No `#D62828`.                           |
| O4  | Club data model    | Extend the existing `clubs` schema; no parallel tables, no copying of posts.                                               |
| O5  | Team tab           | Students: first name + title + verified badge only (no photo, surname or profile link). Posts still never name the author. |
| O6  | Member expiry      | Members keep a yearly expiry + renewal (like 15B grants); end on graduation, ban or deletion.                              |
| O7  | People tab         | Opens Search preset to the user's college only; no campus filter in Search.                                                |
| O8  | Category mapping   | dance, music → dance_music; drama → cultural; debate → literary; old value kept.                                           |

## 1. Colleges, clusters, users (spec 26A)

- `platform.colleges` already has `id, name, short_name, cluster_id, email_domains[], city,
active, created_at` and the view `platform.colleges_v`; `platform.campus_clusters` holds the
  discovery clusters (Phase 24).
- `identity.users.college_id` is **NOT NULL** and set at sign-up:
  - Path 1: exact match of the verified email domain against `email_domains`
    (`identity/domain/email.js` → `findCollegeForDomain`; no subdomains).
  - Path 2 (ID card, `ID_CARD_FALLBACK`): the student picks a college and staff review the card
    before the account is active.
    So the "backfill college_id" step is already done for every user; only **campus** is new.
- JIIT is in `scripts/data/india-colleges.json` (`mail.jiit.ac.in`, city Noida, cluster
  "Delhi NCR") and in the launch checklist (`college-add.js … --domains mail.jiit.ac.in`).
  Whether production already has the JIIT row is unknown from the repo.
- There is **no campus concept** anywhere (tables, contracts, clients).

## 2. Clubs today (Phase 15B + 25) (spec 26C–26E)

- Schema `clubs`: `clubs` (per `college_id`, nullable only for the official Vouch club;
  `category` in debate, dance, music, drama, tech, sports, cultural, literary, social_service,
  other; `about`, `instagram_url`, `website_url`, logo keys, `status` active|hidden,
  `disabled_at`, `official`, `demo`), `access_requests` + `grants` (club heads: staff-reviewed
  request with proof → time-limited grant with `expires_at`, ended by expiry, graduation, ban,
  deletion, revoke or renewal), `guideline_acceptances`, `posts` (kinds update, event,
  announcement; pre-moderation; edits; archive), `post_images`, `post_edits`, `interests`,
  `mutes`, `pins`, `approved_images`, `post_likes`, `post_saves`, `follows` (Phase 25).
- Privacy rule since 15B (ADR 0045 area): **"a post shows the club, never the student who
  posted it."** Likes and follows are counts only.
- Club pages exist (`GET /v1/clubs/{id}`, web `ClubPage`), addressed by id, not slug.
- Feed v1 and v2 rank club posts; v2 boosts followed clubs in `domain/feed-mix.js`
  (`clubScore(… followed)`).
- Follows today: any active (non-pending) profile; no same-college or same-campus check.
- Admin: club access requests, grants, clubs, posts, "Post as Vouch"; reports go to the safety
  queue; notifications module (push) exists.
- Flags: `club.feed` (Feed tab; env `FEED_ENABLED`), `feed.v2` (new feed). No `clubs.v1` or
  `college_hub.v1` yet.

## 3. Events, gossip, search (spec 26B)

- `events.events.college_id` is NOT NULL (the host's college); listing is by city/cluster. No
  campus. No `club_id`.
- `gossip.posts.college_id` NOT NULL; feed index by college. No campus.
- Search (Phase 21) filters by `collegeId` among others. ADR 0089: a filter may only match a field
  the searcher can see on that person's card. Campus is not on any card.

## 4. Gaps and how the spec maps onto the repo

| Spec item                                  | Repo today                            | Plan                                                                                                      |
| ------------------------------------------ | ------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| College table                              | exists                                | reuse                                                                                                     |
| Campus table, `users.campus_id`            | missing                               | `platform.campuses`; `identity.users.campus_id` nullable                                                  |
| Campus of single-campus colleges           | —                                     | every college gets one default campus (named after its city); users there get it automatically            |
| JIIT seed                                  | data file only                        | migration adds Sector 62 / Sector 128 only if a college with `mail.jiit.ac.in` exists; dev seed adds JIIT |
| Club, slug per campus, faculty, recruiting | `clubs.clubs` without these           | add columns (nullable / defaults); slug backfilled from name                                              |
| ClubMember admin/editor                    | `grants` (heads, expiring)            | superseded (owner, after 26A): `role` + `title` columns on `clubs.grants`; no new table, no migration     |
| ClubFollow with `notify`                   | `clubs.follows`                       | add `notify` column                                                                                       |
| ClubPost `post`/`announcement`, pinned     | `clubs.posts` + `pins`                | reuse; no copy                                                                                            |
| ClubClaim / ClubHandover                   | `access_requests` is close to a claim | new `claims`, `handovers` tables                                                                          |
| Categories enum                            | different list                        | new list; old value kept in `legacy_category` so the migration is reversible                              |
| follower_count / post_count                | computed                              | counters updated in the same transaction + daily reconcile                                                |

## 5. Owner adjustments after stage 26A (2026-12-13)

- 26B as specified; when the student's campus is not set, every Hub tab shows the campus picker.
- 26C/26D: **no new club, post or follow tables and no 15B migration.** Only add what is missing:
  `campus_id`, `status` (unclaimed, active, suspended), `recruiting`, `how_to_join`,
  `founded_year`, a cover image, `faculty_name` / `faculty_dept` / `faculty_verified`, counters
  if absent, and a member role model (admin or editor, plus a title) on `clubs.grants`. Reuse the
  existing pins, likes, saves and follows. Following: same campus and verified only.
- 26E as specified; 26F as specified plus the full integration suite and the web e2e before the PR.
- Night theme everywhere; `#D62828` is never used.
- Migration timestamps: the repo numbers migrations as the next date after the latest one, not
  the real creation date (files committed on 2026-12-12 are dated 25–27 Dec), and the runner uses
  `checkOrder`. Moving the 26A files to 20261213 would put them before migrations already applied
  in production and stop deploys, so they keep 20261229; later Phase 26 files follow them.

### Stage 26C: how the spec maps onto the existing tables

One reversible migration (`clubs/migrations/20261229100400_clubs_pages.sql`); no new tables,
no copying of posts. The Down section restores every Phase 15B value (tested in
`test/db/phase26-clubs.test.js`).

| Spec field                                                                                   | Where it lives                                                                                                                                             |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| status unclaimed / active / suspended                                                        | `clubs.clubs.status`; Phase 15B `hidden` becomes `suspended` (the staff "hide" already meant: page unavailable, posts out of the feed). Down maps it back. |
| campus_id                                                                                    | new nullable column; clubs of one-campus colleges get that campus, others (JIIT) stay college-wide until staff set one                                     |
| slug (unique per campus)                                                                     | new column, from the name; a clash gets the last 6 hex characters of the id; a trigger fills it for every insert path                                      |
| category                                                                                     | new list (decision O8); the 15B value is kept in `legacy_category`; club posts' denormalised category follows                                              |
| recruiting, how_to_join, founded_year, cover, faculty_name / faculty_dept / faculty_verified | new columns (faculty: a name and department only, never an account)                                                                                        |
| follower_count, post_count                                                                   | new columns kept by triggers in the same transaction (posts count when published and not hidden, disabled or deleted)                                      |
| ClubMember admin / editor + title                                                            | `clubs.grants.role` + `title`; every 15B grant is a head, so `admin`, titled with the role from its access request; renewals keep role and title           |
| ClubFollow notify                                                                            | `clubs.follows.notify` (default off)                                                                                                                       |
| ClubPost pinned (max 1)                                                                      | the existing `clubs.pins` table, new kind `club` with `scope_club_id`; a unique index allows one per club; staff feed pins are kind `feed`                 |
| ClubPost type announcement                                                                   | `clubs.posts.announcement` flag (kind stays `update`, so the feed queries are unchanged)                                                                   |
| bio / description, socials                                                                   | the existing `about`, `instagram_url`, `website_url` (not in the owner's list of missing fields; no LinkedIn column)                                       |

Follows with `clubs.v1` on: a verified student (active account, not past graduation) of the
club's college, and of its campus when the club has one. Refusals are `403 FORBIDDEN` with
`details.reason` (`other_campus`, `other_college`, `not_active`, `graduation_lapsed`). With the
flag off, Phase 25 follows are unchanged.

**Follow-up (owner review of 26C).** While `clubs.v1` is off nothing of the remap is visible:
every user and admin response (club page and list, feeds, my club access, admin club panels)
returns the Phase 15B category (`legacy_category`, or `dance_music` → `dance`,
`entrepreneurship` → `other` for clubs created since) and any non-active status as `hidden`.
Old category filters (`?category=drama`) match by the 15B value; admin `status=hidden` lists
suspended and unclaimed clubs. Requests may still name an old category; it is stored remapped
with the old value kept. The Phase 15B integration tests run unchanged with the flag off;
`test/modules/phase26/club-legacy-view.integration.test.js` covers both flag states.

Released clients: the API client does not validate responses (no zod parsing), so an unknown
enum value cannot crash a screen; the worst case is a missing label. The mobile app is 1.0.0
(`appVersionSource: remote` in EAS); the build profiles are development, preview (store,
staging channel), production and apk (internal); store submissions go to the internal track as
drafts, and roadmap task P15.6 (mobile builds, launch) is still open, so there is no public
release. The EAS build history itself cannot be read from this environment.

Counters: the daily `clubs.tick` recomputes `follower_count` and `post_count` and logs a
warning when any drifted; `apps/api/scripts/clubs-reconcile.js` does the same on demand.

### Stage 26D: directory and club pages

Owner answers (2026-12-13): members are added with **one-time invite codes** (7 days,
`CLUB_INVITE_DAYS`) that a verified student of the same college and campus redeems to become an
editor; editor grants **expire yearly** (`CLUB_GRANT_MONTHS`) and the club admin renews them;
admins, editors and open invites share the `CLUB_MAX_POSTERS` cap. Pre-moderation still applies.

- New table `clubs.member_invites` (hash of the code only; reversible). It is not one of the
  Club/ClubPost/ClubFollow tables the owner ruled out.
- `GET /v1/clubs/{id}` takes an id or a slug (slug only with `clubs.v1`; slugs resolve in my
  college, my campus first). Mutations take ids. A suspended club is 404 and clients show
  "This club page is unavailable".
- The directory is a new endpoint, `GET /v1/club-directory`, so the 15B `listClubs` is unchanged.
- Team tab: first name, title, verified badge (O5); posts still never name their author.
- Editors edit and delete only their own posts; club admins any of the club's. One club pin per
  club (a new pin replaces the old one). Announcements are update posts with a flag.
- Followed-club boost in the feed v2 mix is configurable (`CLUB_FOLLOW_BOOST`, default 2).
- Not yet: cover upload (cover stays empty). The Events tab and claiming came in 26E.

### Stage 26E: claims, handover, club events, staff tools, notifications

Owner answers (2026-12-13): a club event is **hosted by the club** (the event page names the club;
the member who made it is kept for staff only); the handover **successor must already be an
editor** of the club; a **claim needs a proof photo**, with a short note and the club link optional.

- Claims reuse the 15B access request (new kind `claim`, `club_link` nullable for claims only, new
  `note` column; migration `20261229100600`, reversible). A claim is any request for an
  `unclaimed` page while `clubs.v1` is on; the claimant must be at the club's campus. The 15B
  limits apply (one open request per person, `CLUB_REQUESTS_PER_DAY`). Approving one activates the
  club, makes the claimant its admin and rejects the other open claims (each claimant is told).
- Handover: new table `clubs.handovers` (one open per club). An admin nominates an editor and
  chooses to stay as an editor or leave; staff (moderators, like access requests) approve or
  reject; both people are notified. Approval re-checks that both are still members and that the
  successor is verified and still at the club's campus. A handover is cancelled when either
  person leaves, is removed, expires, graduates, is banned or deletes their account.
- Club events: `events.events.club_id` (migration `20261229100700`, reversible). The clubs module
  checks membership and calls the events module's in-process API (`createForClub`,
  `clubEvents`); every Phase 23 rule still applies (the creator must be an approved host). The
  event detail returns `host: null` and `clubId`, and clients show the club; "report host" is
  hidden for club events (the event itself can still be reported).
- Staff tools: create an unclaimed club (name, category, about, campus or college), assign a
  campus, mark the faculty coordinator checked, decide handovers; new panels "Clubs without a
  campus" (owner item 2: clubs of single-campus colleges got a campus in 26C, so this lists the
  multi-campus colleges, JIIT; `collegeId` narrows it to one college) and "Club handovers".
  Suspend/unsuspend, removing members and deleting any post are the existing 15B actions.
- New-post notifications: the first time a post is published, followers with the bell on (never
  the author) get one push, in batches of 500 (`club.post_notified.v1`). The push names the club
  only. Turning the bell on follows the 26C follow rule (the club's college and campus), so a
  follow kept from before `clubs.v1` is never told about an "only my college" post.
- Not yet: the logo upload in the staff "create club" form (the club admin adds it after the
  claim).

### Decisions since 26C: answered by the owner, and made by me

Owner answers (2026-12-13), asked as questions in the session:

| Stage | Question                                                | Answer                                       |
| ----- | ------------------------------------------------------- | -------------------------------------------- |
| 26D   | How a club admin adds an editor (users have no handles) | One-time invite code                         |
| 26D   | Rules for editors (no 15B proof or staff review)        | Yearly expiry, shared `CLUB_MAX_POSTERS` cap |
| 26E   | Who a club event names as host                          | The club (student host kept for staff only)  |
| 26E   | How the successor is picked                             | A current editor of the club                 |
| 26E   | Proof for a claim                                       | Proof photo required, club link optional     |

Made by me, not explicitly answered (each can be changed; reasons given):

| Stage         | Decision                                                                                                                                                                                                   | Why                                                                                                                                       |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 26C           | 15B `hidden` becomes `suspended` (Down maps back)                                                                                                                                                          | The 15B staff hide already meant "page unavailable, posts out of the feed".                                                               |
| 26C           | Clubs of multi-campus colleges (JIIT) keep `campus_id` null until staff set one                                                                                                                            | Guessing a campus would show a club to the wrong students; staff assign it (26E panel).                                                   |
| 26C           | Slug clash gets the last 6 hex characters of the id                                                                                                                                                        | Unique per campus without asking the club to rename.                                                                                      |
| 26C           | Follow refusals are `403` with `details.reason` (`other_campus`, `other_college`, `not_active`, `graduation_lapsed`)                                                                                       | Clients can explain why; no new error code in the contract.                                                                               |
| 26C           | Counters kept by triggers, reconciled daily (`clubs.tick`) and by script                                                                                                                                   | One transaction per change; drift is logged, never silent.                                                                                |
| 26C           | Announcements are a flag on update posts; club pins reuse `clubs.pins` (kind `club`)                                                                                                                       | No new tables (owner adjustment); feed queries unchanged.                                                                                 |
| 26C follow-up | Flag-off mapping for new categories: `dance_music` → `dance`, `entrepreneurship` → `other`; any non-active status → `hidden`; admin `status=hidden` lists suspended and unclaimed                          | Released clients only know the 15B values.                                                                                                |
| 26D           | `GET /v1/clubs/{id}` takes an id or a slug (slug only with `clubs.v1`, my campus first); mutations take ids                                                                                                | Shareable URLs without changing write endpoints.                                                                                          |
| 26D           | A suspended club is `404` to students                                                                                                                                                                      | Same as a 15B hidden club; no hint why.                                                                                                   |
| 26D           | Directory is a new endpoint (`GET /v1/club-directory`)                                                                                                                                                     | `listClubs` (15B) stays unchanged for old clients.                                                                                        |
| 26D           | Editors edit and delete their own posts only; admins any club post                                                                                                                                         | Least privilege for members added without staff review.                                                                                   |
| 26D           | One club pin per club (a new pin replaces the old)                                                                                                                                                         | Spec: max 1.                                                                                                                              |
| 26D           | Invites last 7 days (`CLUB_INVITE_DAYS`) and count toward the poster cap while open                                                                                                                        | Stops an admin from bypassing the cap with open codes.                                                                                    |
| 26D           | Followed-club boost in feed v2 configurable, default 2 (`CLUB_FOLLOW_BOOST`)                                                                                                                               | A small nudge that does not crowd out other content.                                                                                      |
| 26E           | A claim is any access request for an `unclaimed` page while `clubs.v1` is on; the claimant must be at the club's campus                                                                                    | Reuses 15B limits (one open request, per-day cap).                                                                                        |
| 26E           | Approving a claim rejects the other open claims, and each claimant is told                                                                                                                                 | One admin per claimed page; nobody is left waiting.                                                                                       |
| 26E           | Handovers are decided by moderators (like access requests); creating clubs, assigning campuses and the faculty check need admin                                                                            | Same split as the 15B queues.                                                                                                             |
| 26E           | Approval re-checks both people; a handover is cancelled when either leaves, is removed, expires, graduates, is banned or deletes their account                                                             | No transfer to someone no longer eligible.                                                                                                |
| 26E (privacy) | A club event returns `host: null` to every user; the creating member is visible to staff only; "Report host" is hidden for club events (the event itself can be reported)                                  | Keeps the 15B rule that club activity never names a student; follows the owner's "the club" answer.                                       |
| 26E (privacy) | New-post pushes name the club only, never the author, and skip the author; the bell needs the 26C follow rule, so a follow kept from before `clubs.v1` cannot receive pushes about "only my college" posts | A push is shown on lock screens; it must not leak who posted or reach students outside the audience.                                      |
| 26E           | One push per post, on first publish only (edits do not re-notify), batches of 500; dedupe key includes the user                                                                                            | Avoids repeat pushes; the dedupe key is globally unique.                                                                                  |
| 26E           | "Clubs without a campus" lists active clubs with no campus at any college (filter `collegeId` for one)                                                                                                     | Single-campus clubs already got their campus in 26C, so in practice this is JIIT.                                                         |
| 26F           | Dev seed creates JIIT Noida only if missing and leaves an existing one in place; it refuses production (NODE_ENV or a non-local database)                                                                  | Safe on any dev or test database.                                                                                                         |
| 26F           | Club cover upload is not built; listed as a known issue                                                                                                                                                    | It needs a new media purpose, moderation and storage path; out of this PR's size. Logo upload on staff-created clubs is in the same list. |
| 26 follow-up  | Placeholder logo for clubs without one: initials on a category colour from the night theme, the same on web, mobile and admin; no staff upload (B2)                                                        | Owner answer 1; the claimer uploads the real logo.                                                                                        |
| 26 follow-up  | New upload purpose `club_cover` on the `club_logo` moderation path; at most 5 MB, a wide banner (2:1 to 4:1, ≥ 900 px wide) checked on the processed image                                                 | Owner answer 2; a non-banner is recorded as rejected and never shown.                                                                     |
| 26 follow-up  | Every club admin can change the cover (and the logo); editors cannot                                                                                                                                       | Owner answer 3.                                                                                                                           |
| 26 follow-up  | A pending image is shown only after it passes; replaced images are released at once, unused ones after 7 days by `clubs.tick`                                                                              | Never show unchecked content; no orphaned storage.                                                                                        |

### Contracts: v1 restored, one-time diff exception

PR #48 (merged 2026-12-13) reached `main` with two breaking v1 response changes that the
`contracts:diff` gate would have refused had lint not failed first:

- `host` became nullable on `getEvent`, `createEvent` and `updateEvent` (26E: a club event names
  the club, never the student host);
- `clubLink` became nullable on `adminListClubRequests` and `adminDecideClubRequest` (26D: a
  claim may come without a link).

Owner decisions (2026-12-13):

| Question                                                         | Owner's answer                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| How to ship a nullable host                                      | v2 beside v1: `getEventV2` / `updateEventV2` (`/v1/events/{eventId}/v2`) allow `host: null`; v1 keeps a host on every event and returns `NOT_FOUND` for a club event. `createClubEvent` returns the v2 shape; `createEvent` (v1) never creates a club event. Web and mobile read and edit through v2. |
| Admin claim without a link                                       | `clubLink` is never null: a claim without one shows `https://vouch.invalid/claim` (as renewals already use `vouch.invalid`). `kind: 'claim'` marks a claim, so no extra flag.                                                                                                                         |
| Restoring v1 on `main` is itself a narrowing (`X \| null` → `X`) | Option 1: a one-time exception for exactly the five paths, in `packages/contracts/tooling/exceptions.js`.                                                                                                                                                                                             |
| Admin UI                                                         | When `kind === 'claim'` the link is never clickable; without a link it reads "Claim — no link". Other requests link out (`https` only, new tab, `noopener noreferrer`).                                                                                                                               |

How the exception is bounded (tests in `packages/contracts/test/diff.test.js`):

- five entries, each an exact path and message (`union replaced by a single schema`), no
  wildcards; each carries this reason and a link to this section;
- a change is excused only if the new schema is the old non-null option unchanged, so a field
  removed or changed inside `host` or `clubLink` still fails;
- every other narrowing or widening, on any path, still fails; widening an excepted path fails;
- the check prints entries nothing matched, so they are removed once this is on `main`.

**Removed (2026-12-17).** With PR #49 on `main` the five entries matched nothing (`contracts:diff`
listed them as unused), so `DIFF_EXCEPTIONS` is empty again. The mechanism and its tests stay;
the tests use the five entries as a fixture.

## 6. Questions for the owner (asked before stage 26A)

See the conversation of 2026-12-13; answers are recorded in `docs/PROGRESS.md`.

1. **Team tab vs. the 15B privacy rule.** Showing student heads and editors reveals who runs a
   club, which 15B deliberately hid.
2. **Member expiry.** 15B grants expire and need renewal; the spec's members do not.
3. **People tab preset to campus.** A campus filter in Search would match a field that is not on
   anyone's card (ADR 0089).
4. **Category mapping** for existing clubs (debate, dance, music, drama → new list).
