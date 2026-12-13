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

## 6. Questions for the owner (asked before stage 26A)

See the conversation of 2026-12-13; answers are recorded in `docs/PROGRESS.md`.

1. **Team tab vs. the 15B privacy rule.** Showing student heads and editors reveals who runs a
   club, which 15B deliberately hid.
2. **Member expiry.** 15B grants expire and need renewal; the spec's members do not.
3. **People tab preset to campus.** A campus filter in Search would match a field that is not on
   anyone's card (ADR 0089).
4. **Category mapping** for existing clubs (debate, dance, music, drama → new list).
