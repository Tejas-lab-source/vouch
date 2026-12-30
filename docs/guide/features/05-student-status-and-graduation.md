# Feature 05 · Student status and graduation

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Vouch is for current students. Two rules keep it that way. **Student verified**: some parts of the
app (clubs, events, gossip, Radar, search, the College Hub) are open only to accounts proven to be
students. **Graduation**: a college-email account gives its graduation year; when that year ends,
the profile is hidden until the student confirms a later year with a new college-email code.

## 2. Status and flag

**Status: Working.** No flag. Settings (code defaults, in
`apps/api/src/modules/identity/adapters/wiring.js`):

| Setting                    | Default | Meaning                                                        |
| -------------------------- | ------- | -------------------------------------------------------------- |
| `GRADUATION_DATE`          | `07-01` | The year ends on 1 July, 00:00 India time (`graduationDueAt`). |
| `GRADUATION_REMINDER_DAYS` | 30      | "Due soon" starts 30 days before.                              |
| `SIGNUP_REQUIRE_GRAD_YEAR` | `true`  | New college-email sign-ups must give a future year.            |

## 3. What the user sees

- **A face-verified member** opening Clubs, Events, Gossip, Radar or Search sees "Verify you're a
  student" with a button to upload a student ID ([feature 03](03-id-card-verification.md)).
- **An older account with no graduation year** is asked for it once.
- **30 days before 1 July** of their year: a banner (`GraduationBanner`) and a push reminder.
- **After 1 July**: the profile is hidden from others and the banner asks them to re-verify. They
  type their college email (it may be the same one), get a code, enter it with a later year, and
  the profile shows again.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant J as Job identity.graduationTick (daily)
  participant I as identity
  participant O as Outbox / worker
  participant P as profiles
  participant C as clubs
  participant N as notifications
  J->>I: tick: find accounts that changed state
  I->>I: setGraduation(status lapsed) + emit user.graduation_changed.v1
  O->>P: onGraduationChanged: hide profile (reason graduation)
  O->>C: onGraduationChanged: end club access
  O->>N: onGraduationChanged: push reminder
  Note over I: later the student re-verifies
  I->>I: reverify: status ok + emit event
  O->>P: unhide profile
```

## 5. Full code flow

### Student-only parts

1. **`apps/api/src/platform/use-case.js` → `createUseCaseFactory`**: before a use case runs, it
   checks `isStudentOnly(name)` (`apps/api/src/platform/student-status.js`). The list
   `STUDENT_ONLY` is the whole `clubs.`, `events.`, `gossip.`, `radar.` and `search.` modules plus
   the four campus use cases. `STUDENT_LOCK_EXEMPT` keeps `radar.disablePresence`,
   `radar.stopSession` and `events.config` open (you can always stop sharing your location).
2. For a user token it calls **`createStudentStatus` → `require(userId)`**, which reads the view
   `identity.student_status_v`. Not verified → `STUDENT_VERIFICATION_REQUIRED` with
   `details.action: 'upload_student_id'`. The token's `sv` claim is **never** trusted for this.
3. The client maps that code to `student.required.body`
   (`packages/features-core/src/auth.js` → `ERROR_KEYS`).
4. `GET /v1/me/student-status` → `getStudentStatus`
   (`apps/api/src/modules/identity/application/biometric.js`) tells the app whether to show the
   "upload your student ID" action. The rule itself is `studentVerifiedOf`
   (`application/sessions.js`): active and verified by college email or an approved ID.

### Graduation

5. **Sign-up:** feature 01 step 17.2 checks the year with `acceptableGradYear`
   (`apps/api/src/modules/identity/domain/graduation.js`).
6. **Old accounts:** `POST /v1/me/grad-year` → `makeGraduation` → `setGradYear` in
   `apps/api/src/modules/identity/application/graduation.js`. Only when no year is set
   (`GRAD_YEAR_ALREADY_SET` otherwise). The web hook is in
   `packages/features-core/src/profile/index.js`.
7. **Daily job:** `identity.graduationTick` (schedule `identity.graduation-tick`, cron
   `37 1 * * *` = 07:07 India time, in `apps/api/src/modules/identity/manifest.js`) calls `tick`
   up to 20 times in a row (500 accounts each). `graduationOf` decides `ok`, `due_soon` or
   `lapsed`. It applies to college-email accounts and to face accounts whose ID was approved
   (`faceUpgradedAt`); other ID-card accounts are `not_applicable`.
8. **`record`** saves the state (`users.setGraduation`) and emits **`user.graduation_changed.v1`**.
9. **Listeners:**
   - Profiles `onGraduationChanged` (`apps/api/src/modules/profiles/application/events.js`):
     `lapsed` adds the hidden reason `graduation`; `ok` removes it; the card cache is cleared.
   - Clubs `onGraduationChanged` (`apps/api/src/modules/clubs/application/consumers.js`):
     `lapsed` ends the person's club posting access.
   - Notifications `onGraduationChanged`: a reminder for `due_soon` and `lapsed`.
10. **Re-verify:** `POST /v1/me/reverify/otp` → `requestReverifyOtp` (a "sensitive" use case:
    the session is checked in Postgres, `makeSessionGuard`). The email must be of the account's
    **own** college. Limit `identity:reverify:user:{userId}` (3 per 15 min). The code is stored
    under a key made by `reverifyKey(userId, emailHmac)` for 10 minutes.
11. `POST /v1/me/reverify` → `reverify`: checks the code (5 tries), checks the new year is still
    ahead, uses up the code and records `ok` with `verifiedAt`.

## 6. Data flow with fake examples

```json
{ "email": "aarav@fakecollege.edu.in", "code": "123456", "gradYear": 2028 }
```

Answer: `{ "gradYear": 2028, "status": "ok" }`.

`user.graduation_changed.v1` payload: `{ "userId": "…", "status": "lapsed", "gradYear": 2026, "changedAt": "2026-07-01T01:37:00.000Z" }`.

## 7. Tables and Redis keys

`identity.users` (`grad_year`, `graduation_status`, `graduation_verified_at`, `face_upgraded_at`),
the view `identity.student_status_v`, `profiles.profiles` (`hidden_reasons`), `clubs.grants`;
Redis `identity:otp:*` (re-verify codes), `platform:rl:identity:reverify:user:*`.

## 8. External services

Resend (the re-verify email), Expo push (reminders).

## 9. Security checks and limits

- The student lock is enforced on the server for every listed use case, from the database, not
  from the token.
- Re-verification needs an email of the same college; a code is single-use and short-lived.
- Location sharing can always be switched off, even when locked.

## 10. What can go wrong

| Problem                  | Code                            | User sees                                     |
| ------------------------ | ------------------------------- | --------------------------------------------- |
| Not a verified student   | `STUDENT_VERIFICATION_REQUIRED` | `student.required.body` with an upload button |
| Email of another college | `EMAIL_DOMAIN_NOT_ALLOWED`      | "Use an email address of your own college."   |
| Year already in the past | `VALIDATION_FAILED`             | "Your graduation year must still be ahead."   |
| Year already set         | `GRAD_YEAR_ALREADY_SET`         | `common.error`                                |

## 11. Tests that cover it

- `apps/api/test/modules/identity/graduation.test.js`.
- `apps/api/test/modules/phase15a/path1.integration.test.js`.
- `apps/api/test/modules/phase30/student-lock.integration.test.js`.

## 12. Summary

1. "Student verified" means active and verified by college email or an approved ID.
2. The platform locks clubs, events, gossip, Radar, search and campus use cases for others.
3. College-email accounts carry a graduation year that must still be ahead.
4. A daily job marks accounts `due_soon` or `lapsed` and emits `user.graduation_changed.v1`.
5. A lapsed profile is hidden until a new college-email code confirms a later year.
