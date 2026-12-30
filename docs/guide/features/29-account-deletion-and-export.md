# Feature 29 · Account deletion and data export

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

A user can **download** all the personal data Vouch holds about them, and **delete** their
account. Deleting signs them out everywhere at once, and every module must erase that person's
data within 30 days. These are rights under India's data protection law (**DPDP**, the Digital
Personal Data Protection Act): the right to access your data and the right to erasure.

## 2. Status and flag

**Status: Working.** No flag. Code values: the erasure deadline is 30 days (`ERASURE_DELAY_MS` in
`apps/api/src/modules/identity/domain/session.js`). Encrypted contact details are kept for legal
reasons for `LEGAL_RETENTION_DAYS` (default 180) unless a legal hold applies. Reports stay as
moderation records for a year after they close ([feature 27](27-reports-and-warnings.md)).

## 3. What the user sees

1. In Settings → Account (`AccountActions`), they tap "Download my data". A JSON file (a text
   file of named values) downloads with their data from every module.
2. They tap "Delete account" and confirm. They are signed out on every device at once.
3. If they try to sign in again, they see "This account is being deleted."

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant U as App
  participant I as API identity
  participant P as Postgres
  participant B as Event relay
  participant M as 12 modules
  participant S as Staff (admin)
  U->>I: DELETE /v1/me
  I->>I: requireLiveSession
  I->>P: mark deleted, revoke sessions
  I->>P: outbox user.deleted.v1 (eraseBy +30 days)
  I-->>U: deleted, erasureDueBy
  B->>M: user.deleted.v1 to each module
  M->>P: erase own data and record deletion task
  S->>I: GET /v1/admin/deletions/overdue
```

## 5. Full code flow

**Export**

1. `apps/web/src/features/account/AccountActions.jsx` → `useExportData`
   (`packages/features-core/src/settings/index.js`) → `GET /v1/me/export`.
2. `identity.exportData` (`apps/api/src/modules/identity/application/account.js`) is wrapped in
   `sensitive`, so a revoked session cannot use it. It calls `collectPersonalData`:
   - identity's own data: account basics, devices and consents. The email is **not** included,
     because only a keyed hash of it is stored.
   - then each module's `exports` hook, declared in its manifest and collected into the
     `exporters` map by `apps/api/src/platform/registry.js`.
3. The answer is `{ generatedAt, data: { identity: …, profiles: …, chat: …, … } }`.

**Delete**

4. `useAccountActions().deleteAccount` → `DELETE /v1/me` → `identity.deleteAccount`
   (`account.js`):
   - The first call needs a live session (`requireLiveSession`). A repeat returns the same answer
     and changes nothing.
   - In one transaction: `stores.users.markDeleted` sets the status to `deleted`, and copies the
     encrypted email and phone to `identity.retained_contacts` with a purge date (legal
     retention). `revokeAllForUser` revokes every session.
   - **Legal hold:** if `stores.legalHolds.active` finds a hold (a lawful request,
     [feature 30](30-grievances-and-lawful-requests.md)), it emits
     **`user.erasure_deferred.v1`** instead. The account is hidden now and erased when the last
     hold ends.
   - Otherwise it emits **`user.deleted.v1`** with `eraseBy` (30 days later).
   - After commit, `revocations.announce` closes open sockets.
5. **Fan-out:** 12 modules subscribe to `user.deleted.v1`: chat, clubs, discovery, events,
   gossip, matching, media, notifications, profiles, radar, safety and search. Each erases its own
   data (for example safety's `eraseUser` deletes blocks, and notifications' `eraseUser` deletes
   preferences).
6. **Tracking:** when a consumer handles `user.deleted.v1`, `apps/api/src/platform/events/consume.js`
   writes a row in `platform.deletion_tasks` (user, module, time) in the same transaction.
7. **Overdue check:** `GET /v1/admin/deletions/overdue` → `listOverdueDeletions`
   (`apps/api/src/modules/admin/application/admin.js`) compares the modules that subscribe to
   `user.deleted.v1` with the finished tasks, for accounts deleted more than a day ago. The nightly
   consistency job (`apps/api/src/platform/jobs/consistency.js`) checks the same
   ([feature 37](37-background-jobs.md)).
8. **Signing in again:** `verify-otp.js` answers `FORBIDDEN` "This account is being deleted.".
9. **Later purge:** the identity retention job removes retained contacts after their purge date
   (`apps/api/src/modules/identity/application/retention.js`), unless a hold applies.

## 6. Data flow with fake examples

`DELETE /v1/me` answer:

```json
{ "deleted": true, "erasureDueBy": "2027-02-03T10:00:00.000Z" }
```

`GET /v1/me/export` (shortened):

```json
{
  "generatedAt": "2027-01-04T10:00:00.000Z",
  "data": {
    "identity": {
      "account": { "publicId": "p-1…", "status": "active", "gradYear": 2028 },
      "email": "Not stored: only a keyed hash of your college email is kept.",
      "devices": [{ "platform": "android", "appVersion": "1.4.0" }],
      "consents": [{ "noticeVersion": "…", "purposes": ["core"] }]
    },
    "profiles": { "…": "…" },
    "notifications": { "…": "…" }
  }
}
```

## 7. Tables and Redis keys

`identity.users` (status, deleted time), `identity.auth_sessions`, `identity.retained_contacts`,
`identity.legal_holds`, `platform.deletion_tasks`, the outbox and inbox tables, and every module's
own tables. Redis: session revocation messages.

## 8. External services

Storage deletes (photos and private files) through the media module. No other service.

## 9. Security checks and limits

- Both export and deletion need a live session.
- Deletion signs out everywhere at once.
- Every module must confirm its erasure, and staff can see overdue ones.
- Contact data is kept encrypted only for the legal period, and a legal hold delays erasure.
- A banned account that is deleted still cannot sign up again
  ([feature 28](28-bans-restrictions-appeals.md)).

## 10. What can go wrong

| Problem                 | What happens                                                | User sees                        |
| ----------------------- | ----------------------------------------------------------- | -------------------------------- |
| Old session             | `UNAUTHENTICATED`                                           | Sign in again first              |
| A module fails to erase | The event retries. The task stays open and shows as overdue | Nothing                          |
| Under a legal hold      | Erasure waits                                               | They are signed out as usual     |
| Sign in after deletion  | `FORBIDDEN`                                                 | "This account is being deleted." |

## 11. Tests that cover it

- `apps/api/test/modules/identity/identity.integration.test.js` and
  `apps/api/test/modules/identity/use-cases.test.js`.
- `apps/api/test/modules/phase14/sessions.integration.test.js`.
- `apps/api/test/modules/matching/matching.integration.test.js` (erasure in matching) and many
  module tests that check their `user.deleted.v1` handler.

## 12. Summary

1. Export collects identity data plus every module's `exports` hook.
2. Deletion marks the account, revokes sessions and emits `user.deleted.v1`.
3. Twelve modules erase their own data within 30 days.
4. `platform.deletion_tasks` tracks each module, and staff see overdue ones.
5. Legal holds and legal retention are the only reasons data stays longer.
