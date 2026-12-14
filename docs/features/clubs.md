# College Hub and College Clubs (Phase 26)

The College Hub is a student's home for their own college and campus: the clubs directory,
club events, campus gossip and people. Club pages extend the Phase 15B clubs (the same tables,
grants and pre-moderation) with campuses, a member model, claiming, handover, club events and
notifications. Decisions and their reasons are in `docs/audits/PHASE_26_AUDIT.md` (owner
decisions O1–O8 and section 5); progress is in `docs/PROGRESS.md`, "Phase 26 run".

## Flags

| Flag             | Env default           | Production (`render.yaml`) | Turns on                                                                                                                                                                     |
| ---------------- | --------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `college_hub.v1` | `COLLEGE_HUB_ENABLED` | off                        | The "🎓 Your College" header chip, the College Hub (Clubs, Events, Gossip, People tabs), the campus picker and campus-change requests.                                       |
| `clubs.v1`       | `CLUBS_ENABLED`       | off                        | Club pages (cover, tabs, team, about, manage), the new categories and statuses, campus follow rules, members and invites, claims, handover, club events, bell notifications. |

Both are on in dev and test (`.env.example`). With `clubs.v1` off every response keeps the
Phase 15B shape (15B categories, `hidden` for any non-active status) and Phase 25 follows are
unchanged; `test/modules/phase26/club-legacy-view.integration.test.js` covers both states.

**Turning them on** (staff first, then everyone): admin console → Flags → the flag, or
`PUT /v1/admin/flags/<key>` with `{ "enabled": true, "rules": [...] }`. Flags are cached for
30 s. Turn `college_hub.v1` on before `clubs.v1` (the Hub hosts the directory). Before the
production switch: run the campus backfill for multi-campus colleges
(`scripts/campus-backfill.js`), assign campuses to JIIT clubs (admin panel "Clubs without a
campus"), and read the checklist at the end of this page.

## Data model

No new club, post or follow tables (owner adjustment after 26A). Every migration is additive
and reversible; the Down sections restore every Phase 15B value.

| Migration (all `20261229…`)                    | What it adds                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `100000` platform campuses                     | `platform.campuses` (JIIT Noida gets Sector 62 and Sector 128; every other college one "Main campus"), a trigger for new colleges, `platform.campuses_v`                                                                                                                                                                                                                                |
| `100100` identity campus                       | `identity.users.campus_id` (set at sign-up for one-campus colleges), `identity.campus_change_requests`                                                                                                                                                                                                                                                                                  |
| `100200` gossip campus, `100300` events campus | campus columns for scoping the Hub's Gossip and Events tabs                                                                                                                                                                                                                                                                                                                             |
| `100400` clubs pages                           | on `clubs.clubs`: `campus_id`, `slug`, `status` (unclaimed / active / suspended), `legacy_category`, recruiting, how to join, founded year, cover, faculty coordinator (name, department, verified), `follower_count`, `post_count`; on `clubs.grants`: `role` (admin / editor) and `title`; `clubs.follows.notify`; `clubs.posts.announcement`; club pins (`clubs.pins.kind = 'club'`) |
| `100500` member invites                        | `clubs.member_invites` (one-time codes, stored as a hash)                                                                                                                                                                                                                                                                                                                               |
| `100600` claims and handovers                  | `clubs.access_requests` kind `claim` and `note`; `clubs.handovers` (one open per club)                                                                                                                                                                                                                                                                                                  |
| `100700` events club                           | `events.events.club_id`                                                                                                                                                                                                                                                                                                                                                                 |

Follow-up migrations (`20261230…`): `100000` media adds the `club_cover` upload purpose;
`100100` clubs adds `clubs.clubs.pending_logo_upload_id` and `pending_cover_upload_id` (an
upload waiting for its content check) and allows `club_cover` in `clubs.approved_images`.

Counters (`follower_count`, `post_count`) are kept by triggers in the same transaction. The
daily `clubs.tick` recomputes them and logs a warning on drift; `scripts/clubs-reconcile.js`
does the same on demand.

## Permissions

| Who                           | Can                                                                                                                                                                                                             |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any signed-in student         | See the directory and active club pages of their college (campus first); see the Team tab (first name, title, verified badge only); report a club or post.                                                      |
| Verified student, same campus | Follow a club; turn the bell on (a follow kept from before `clubs.v1` must meet the same rule). Refusals are `403` with `details.reason` (`other_campus`, `other_college`, `not_active`, `graduation_lapsed`).  |
| Same campus, page unclaimed   | Claim the page: a proof photo is required, a note and the club link are optional; one open request per person, `CLUB_REQUESTS_PER_DAY`.                                                                         |
| Editor                        | Post (pre-moderation as in 15B), edit and delete their own posts, create club events (they must be an approved Phase 23 host).                                                                                  |
| Club admin                    | Everything an editor can, plus: edit the page, pin one post, mark announcements, edit or delete any club post, invite members (7-day codes, `CLUB_INVITE_DAYS`), renew or remove members, nominate a successor. |
| Moderator                     | Review club access requests and claims, decide handovers, review posts, handle reports.                                                                                                                         |
| Admin                         | Everything a moderator can, plus: create unclaimed clubs, assign campuses, mark the faculty coordinator verified, suspend / unsuspend clubs, revoke posters, delete any post.                                   |

Posts never name their author; club events are hosted by the club (the creating member is kept
for staff only). Admins, editors and open invites share the `CLUB_MAX_POSTERS` cap; grants
expire after `CLUB_GRANT_MONTHS` and are renewed by the club admin.

## Logo and cover

- **Placeholder logo.** A club without a logo shows a generated one: up to two initials of the
  club name ("Robotics Club" → RC; small words such as "of" and "the" are skipped) on a colour
  picked by category from the night theme (`clubPlaceholderLogo` in `@vouch/domain`). Every
  pair is a checked contrast pair (at least 4.5:1); the same placeholder is used on web,
  mobile and the admin clubs list. Staff never upload a logo; the claimer uploads the real one.
- **Who.** Every club admin can change the logo and the cover; editors cannot (`403`).
- **Upload.** `POST /v1/clubs/{id}/page-uploads` with purpose `club_logo` or `club_cover`, then
  `PATCH /v1/clubs/{id}/page` with `logoUploadId` / `coverUploadId` (`null` removes the cover).
  Both go through the same content check as `club_logo` in 15B. An image that has not passed
  yet is kept as pending (`page.pendingImages`, admins only) and shown once it passes; a
  rejected image is never shown and cannot be saved again.
- **Cover limits.** At most 5 MB; after processing, a wide banner: width ÷ height from 2 to 4
  and at least 900 px wide (`CLUB_COVER`). Clients check before uploading; the server checks
  the processed image and records a non-banner as rejected. The logo keeps the general limits.
- **Clean-up.** A replaced or removed image is released from storage at once when nothing else
  uses it; `clubs.tick` releases page images unused for more than 7 days.

## API

User endpoints (contracts in `packages/contracts/src/clubs.js`): `GET /v1/club-directory`,
`GET /v1/clubs/{id}` (id or slug), `PATCH /v1/clubs/{id}/page`, `POST /v1/clubs/{id}/page-uploads`, `GET /v1/clubs/{id}/team`,
`/members`, `/members/{memberId}` (+ `/renew`), `/invites`, `POST /v1/club-invites/redeem`,
`/follow` (with `notify`), `/posts/{postId}/pin`, `GET|POST /v1/clubs/{id}/events`,
`POST|DELETE /v1/clubs/{id}/handover`, claims through `POST /v1/club-access/requests`, campus
through `GET|PUT /v1/me/campus` and `/v1/me/campus/change-requests`.

Club events are read and edited through `GET|PATCH /v1/events/{eventId}/v2`, where `host` is
`null` for a club event (the page names the club, never the student host). The v1 routes
`GET|PATCH /v1/events/{eventId}` keep a host on every event, so they return `NOT_FOUND` for a
club event; `createClubEvent` returns the v2 shape. Staff club requests always carry
`clubLink`: a claim sent without one shows `https://vouch.invalid/claim`, which the admin panel
shows as "Claim — no link" (a claim's link is never clickable).

Notifications: claim and handover decisions (both people), and one push per new published
post to followers with the bell on (never the author), in batches of 500. Pushes name the club
only.

## Admin runbook

Admin console panels (module `clubs`, plus `identity.campus-requests`):

- **Club requests**: access requests and claims (kind column, proof photo, note). Approving a
  claim activates the club, makes the claimant its admin and rejects the other open claims.
- **Clubs**: create an unclaimed club ("Create club": name, category, about, campus), suspend or
  unsuspend, assign a campus, mark the faculty coordinator checked or unchecked.
- **Clubs without a campus**: active clubs of multi-campus colleges with no campus; assign one.
- **Club handovers**: approve or reject. Approval re-checks that both people are still members
  and that the successor is verified and still at the club's campus.
- **Club posters**, **Post reviews**, **Club posts**: the 15B tools (revoke a poster, review,
  delete any post).
- **Campus requests**: approve or reject a student's campus change.

Every action is audited (`club.created`, `club.campus_set`, `club.faculty_verified`,
`club.handover_approved`, …) in the admin audit log.

Common tasks:

1. _A club asks for a page._ Create it unclaimed (Clubs → Create club) and tell them to claim
   it from the app; review the claim in Club requests.
2. _An admin graduates._ They nominate an editor (Manage → Hand over); approve in Club
   handovers. With no editor, revoke the old grant and let the club claim again.
3. _A page breaks the rules._ Suspend it (Clubs); its posts leave the feed and the page shows
   "unavailable". Unsuspend restores it.
4. _Counters look wrong._ Run `node scripts/clubs-reconcile.js` (it recounts and prints how
   many clubs it fixed).

## Dev seed

`pnpm --filter @vouch/api clubs:seed` adds JIIT Noida (if missing), twelve fake students at
Sector 62, eight clubs (seven active with a team, one unclaimed: "Quiz Club (dev)"), posts and
followers (four with the bell on). `clubs:unseed` removes every seed row again. A JIIT college
that already existed is left in place.

Guard (`seedGuard`, tested in `test/scripts/clubs-seed-guard.test.js`): both commands, and the
exported add and remove functions, refuse to run when `NODE_ENV=production`, when the database
is the one in `PRODUCTION_DATABASE_URL` (if set), or when its host is not local or private
(localhost, Docker networks, Compose service names). `CLUBS_SEED_ALLOW_HOST` trusts one more
development host; it never overrides the two production checks.

## Known issues

- By design there is no logo upload in the staff "Create club" form: unclaimed pages show the
  generated placeholder, and the club admin uploads the logo after claiming.
- The post "Save" button still uses the bell icon from Phase 15B.

## Rollback

1. **Flags first.** Turn `clubs.v1` and then `college_hub.v1` off. Clients fall back to the
   Phase 15B/25 club screens and responses at once (30 s flag cache); no data is lost.
2. **Code.** Redeploy the previous release; the new columns and tables are unused by it.
3. **Schema (only if needed).** `pnpm --filter @vouch/api db:migrate:down --count N` from the
   newest migration back (`20261229100700` … `20261229100000`). Each Down restores the 15B
   values: `suspended` and `unclaimed` → `hidden`, categories from `legacy_category`, club pins
   removed, grants lose role and title. Claims become 15B `new` requests (a claim without a
   link gets the placeholder `https://vouch.invalid/claim`; no request row is removed). Data
   that only exists in Phase 26 (campuses, invites, handovers, claim notes, club events'
   `club_id`, bells, announcements, page details) is dropped by the Down, so export it first if
   it must be kept.

## Before production

- [ ] Campus backfill run for every multi-campus college; JIIT clubs given a campus.
- [ ] Staff created the unclaimed pages for the launch colleges.
- [ ] `college_hub.v1` on for staff, checked on web and mobile; then for everyone.
- [ ] `clubs.v1` on for staff, a claim and a handover tried end to end; then for everyone.
- [ ] Follow-ups accepted or scheduled (see the Phase 26 PR): polls, comments, cross-college
      browsing, analytics. (Cover upload and the placeholder logo shipped in the follow-up PR.)
