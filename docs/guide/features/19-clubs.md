# Feature 19 · Clubs (access, pages, members and handovers)

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Student clubs can post in the feed ([feature 18](18-club-feed.md)), but only students who run a
club may post for it. A student **asks for access** with a proof photo and the club's Instagram
or website, and staff approve it. Approval gives a **grant**: permission to post for 12 months.
With `clubs.v1` on, each club also has a **club page** with a team, members added by invite codes,
events, follows and a handover to a new leader.

## 2. Status and flag

**Status: Built but switched off.** Code defaults:

- `club.feed` (`FEED_ENABLED`) false. Every club route goes through the same `viewer` check as the
  feed, so it is off too.
- `clubs.v1` (`CLUBS_ENABLED`) false. No club pages, directory, members, invites or handovers.
  Access requests and posting still work with the older categories.
- `CLUB_MAX_POSTERS` 3, `CLUB_GRANT_MONTHS` 12, `CLUB_GRANT_REMINDER_DAYS` 30,
  `CLUB_REQUESTS_PER_DAY` 3, `CLUB_PROOF_RETENTION_DAYS` 30, `CLUB_INVITE_DAYS` 7 and
  `CLUB_GUIDELINES_VERSION` '2026-12-draft'.

I cannot see the production Admin flags; these are the code defaults only.

## 3. What the user sees

1. On "Post for your club" (`ClubAccessPage`) they choose their club or propose a new one. They
   say their role and add the club link and a proof photo. They give the faculty coordinator's
   name and email. Then they accept the posting guidelines and pass a captcha.
2. They see "Request sent". Later they get an email that it was approved or rejected.
3. With a grant, `ClubPostingPage` lets them write posts and see their own posts.
4. With `clubs.v1` on: a directory of clubs, and a club page (`ClubPage`) with the about text,
   logo and cover, team, events and posts. They can follow, mute and get notified.
5. A club admin can invite members with a one-time code, renew or remove members, and hand the
   club over to another editor.
6. 30 days before a grant ends, they get a reminder and can renew.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant S as Student (ClubAccessPage)
  participant A as API clubs
  participant T as Turnstile
  participant F as Private file storage
  participant P as Postgres
  participant ST as Staff (admin)
  participant N as identity + notifications
  S->>A: POST /v1/club-access/uploads (proof photo slot)
  S->>A: POST /v1/club-access/requests
  A->>A: rate limit (fail closed) and captcha
  A->>T: verify token
  A->>A: eligible, guidelines version, college, posters not full
  A->>F: seal the proof photo (encrypted)
  A->>P: insert access request (coordinator details encrypted)
  ST->>A: decision approve
  A->>P: create club if new, insert grant (12 months)
  A->>N: club.access_decided.v1 (email + push)
```

## 5. Full code flow

1. **Web:** `apps/web/src/pages/club-access/ClubAccessPage.jsx` uses `useMyClubAccess`,
   `useClubAccessUpload` and `useRequestClubAccess` (`packages/features-core/src/clubs/index.js`).
2. **Proof slot:** `POST /v1/club-access/uploads` → `clubs.createClubAccessUpload`
   (`apps/api/src/modules/clubs/application/access.js`) checks the requester (`eligibleRequester`)
   and asks media for an upload slot with the purpose `club_proof` (or `club_logo` for a new club). A request kind is `new`, `claim` or `renewal`.
3. **Request:** `POST /v1/club-access/requests` → `clubs.requestClubAccess`:
   - Rate limits that **fail closed** (if Redis is down, the request is refused):
     `clubs:requests:ip:{ip}` 20 an hour and `clubs:requests:user:{uid}` 3 a day.
   - `identity.verifyCaptcha` (Cloudflare Turnstile) → `CAPTCHA_FAILED`.
   - `eligibleRequester` → `viewer` (active, `club.feed` on) and `eligibility`: a verified student
     before graduation. Otherwise `FORBIDDEN` ("Confirm your graduation year first").
   - The guidelines version must be the current one (`CONFLICT`).
   - An open request already → `CLUB_REQUEST_OPEN`.
   - **Existing club:** it must be visible, at your own college (`CLUB_WRONG_COLLEGE`), you are not
     already a poster, and it has fewer than 3 posters (`CLUB_POSTERS_FULL`). For an unclaimed page
     (`clubs.v1`), the request becomes a `claim` and needs a proof photo and the same campus.
   - **New club:** the name and about text are checked (`checkFeedText`), the name must not exist
     (`normaliseClubName`), and an optional logo must be your own `club_logo` upload.
   - `sealProof` reads the proof bytes from media (`media.takeProof`), encrypts them with
     `pii.seal` and writes them to private storage at `verification/club-proof/{requestId}.enc`.
   - The coordinator's name and email are encrypted (`coordinatorEnc`).
   - Insert into `clubs.access_requests` and record the accepted guidelines
     (`clubs.guideline_acceptances`).
4. **Staff decide:** `POST /v1/admin/club-requests/{id}/decision` → `decideClubRequest`
   (`access.js`). Staff can open the proof with `GET /v1/admin/club-requests/{id}/evidence`.
   - The requester must still be eligible.
   - Approve: create the club if it is new (`stores.clubs.insert`), or activate a claimed page and
     reject the other claims. Insert a grant in `clubs.grants` that ends after 12 months.
   - Reject: save the reason.
   - The proof gets a purge date 30 days later.
   - It emits **`club.access_decided.v1`**. Identity `clubNotice` sends an email, and
     notifications sends a push. The decision is audited.
5. **Club pages (`clubs.v1`):** `apps/api/src/modules/clubs/application/pages.js`:
   - `clubs.listClubDirectory` (`GET /v1/club-directory`) and `GET /v1/clubs/{id}`.
   - `clubs.getClubTeam` shows members by first name, title and a verified badge only.
   - `clubs.updateClubPage` and `clubs.createClubPageUpload` change the about text, logo and cover.
     A cover must be a wide banner (`fitsClubCover` in `onClubImage`).
   - `clubs.createClubInvite` makes a one-time code. Only its hash is stored (`codes.hash`). It
     lasts 7 days and counts toward the 3-poster limit. `clubs.redeemClubInvite`
     (`POST /v1/club-invites/redeem`) is rate limited, so codes cannot be guessed, and creates an
     `editor` grant.
   - `clubs.listClubMembers`, `clubs.renewClubMember` and `clubs.removeClubMember`.
6. **Follow and mute:** `POST`/`DELETE /v1/clubs/{id}/follow` (`clubs.followClub` in
   `apps/api/src/modules/clubs/application/feed.js`), `PATCH /v1/clubs/{id}/follow`
   (`clubs.setClubNotify`) and `POST`/`DELETE /v1/clubs/{id}/mute`.
7. **Handover:** `apps/api/src/modules/clubs/application/stewardship.js` →
   `clubs.nominateClubSuccessor` (the admin picks one of the club's editors) and
   `clubs.cancelClubHandover`. Staff decide with `POST /v1/admin/club-handovers/{id}/decision`,
   which emits `club.handover_decided.v1`.
8. **Club events:** `clubs.createClubEvent` and `clubs.listClubEvents` create and list events in
   the events module for the club ([feature 21](21-events.md)).
9. **Staff tools:** `/v1/admin/clubs` (create, edit, hide), `/v1/admin/clubs/{id}/campus`,
   `/v1/admin/clubs/{id}/faculty` (mark the faculty check as done), `/v1/admin/club-posters`
   (list and revoke grants) and `/v1/admin/club-campuses`.
10. **Lifecycle:** `clubs.tick` (nightly) → `accessTick` sends `club.grant_expiring.v1` 30 days
    before the end and ends expired grants. `POST /v1/club-access/renewals` renews a grant. Clubs
    `onGraduationChanged`, `onUserBanned` and `onUserGone` (`apps/api/src/modules/clubs/application/consumers.js`)
    end the grants of people who graduated, were banned or deleted their account.

## 6. Data flow with fake examples

`POST /v1/club-access/requests` (fake data):

```json
{
  "clubId": "c-1…",
  "roleInClub": "President",
  "clubLink": "https://www.instagram.com/faketech.coding",
  "proofUploadId": "up-9…",
  "coordinatorName": "Dr. Test Teacher",
  "coordinatorEmail": "coordinator@faketech.example",
  "guidelinesVersion": "2026-12-draft",
  "turnstileToken": "fake-token"
}
```

The answer: `{ "requestId": "r-1…", "kind": "new", "status": "pending", "club": { "clubId": "c-1…", "name": "FakeTech Coding Club" }, … }`.

## 7. Tables and Redis keys

`clubs.access_requests` (`coordinator_enc`, `proof_key`), `clubs.grants`, `clubs.clubs`,
`clubs.member_invites`, `clubs.handovers`, `clubs.follows`, `clubs.mutes`,
`clubs.guideline_acceptances`, `clubs.approved_images` and `admin.audit_log`. Private storage:
`verification/club-proof/{requestId}.enc` (purged 30 days after the decision). Redis: the rate
limits `clubs:requests:*` and `clubs:{what}:user:*`.

## 8. External services

Cloudflare Turnstile (captcha), private file storage (proof), the email provider (decisions and
reminders) and Expo push.

## 9. Security checks and limits

- Only verified current students, and only for their own college.
- At most 3 posters per club. Grants end after 12 months, or on graduation, ban or deletion.
- The proof photo and the coordinator's details are encrypted, and the proof is deleted 30 days
  after the decision.
- Invite codes are stored only as a hash and are rate limited.
- Captcha and fail-closed rate limits on requests. Staff decisions are audited.

## 10. What can go wrong

| Problem               | Code                 | User sees                              |
| --------------------- | -------------------- | -------------------------------------- |
| Already asked         | `CLUB_REQUEST_OPEN`  | "You already have a request open"      |
| Wrong college         | `CLUB_WRONG_COLLEGE` | The club cannot be chosen              |
| Club full             | `CLUB_POSTERS_FULL`  | "This club has enough posters"         |
| Captcha failed        | `CAPTCHA_FAILED`     | Try the captcha again                  |
| Not a current student | `FORBIDDEN`          | "Club access is for current students…" |
| Guidelines changed    | `CONFLICT`           | "Read and accept the current version"  |

## 11. Tests that cover it

- `apps/api/test/modules/phase15b/club-access.integration.test.js`,
  `club-admin.integration.test.js` and `club-hardening.integration.test.js`.
- `apps/api/test/modules/phase26/club-pages.integration.test.js`,
  `club-stewardship.integration.test.js`, `club-follow.integration.test.js`,
  `club-page-images.integration.test.js` and `club-legacy-view.integration.test.js`.
- `packages/features-core/test/clubs.test.jsx` and `club-pages.test.js`.

## 12. Summary

1. Students ask for club access with a proof photo, a link and a captcha.
2. Staff approve, which creates a 12-month grant (at most 3 per club).
3. Proof photos and coordinator details are encrypted and purged later.
4. With `clubs.v1`: club pages, invites, members, follows and handovers.
5. Grants end on expiry, graduation, ban or deletion. Everything is off by default.
