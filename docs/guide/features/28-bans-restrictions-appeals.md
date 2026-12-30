# Feature 28 · Bans, feature restrictions and appeals

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

There are two levels of punishment. A **ban** suspends the whole account: the person is signed
out everywhere and cannot sign in or sign up again with the same email or phone. A **feature
restriction** turns off just one feature (Radar, Gossip, Search or hosting events) for one
person. A banned person can send one **appeal** (a request to look at the ban again) using a
short-lived link.

## 2. Status and flag

**Status: Working.** No flag. Code defaults (`packages/contracts/src/env.js`): the appeal token
lives 30 minutes (`APPEAL_TOKEN_TTL_MINUTES`). Restrictions can be made by staff or
automatically:

| Automatic restriction | Trigger                                             | Where                      |
| --------------------- | --------------------------------------------------- | -------------------------- |
| `radar`               | 3 weighted radar reports in 7 days, or odd movement | [feature 23](23-radar.md)  |
| `gossip`              | 3 blocked posts in a day                            | [feature 22](22-gossip.md) |
| `search`              | 3 search alerts in 7 days                           | [feature 24](24-search.md) |
| `events_host`         | upheld reports or low ratings                       | [feature 21](21-events.md) |

## 3. What the user sees

- **Restricted:** that one feature says it is not available. They are never told the reason, the
  count or who reported them (`FEATURE_RESTRICTED`). Everything else keeps working.
- **Banned:** they are signed out on every device. When they try to sign in, they see "This
  account has been suspended." and a link to the appeal page (`AppealPage`).
- **Appeal:** on the appeal page they write a statement and send it. Later, with a new sign-in
  attempt, they can check the status: pending, upheld or overturned.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant S as Moderator
  participant A as API safety
  participant P as Postgres
  participant I as identity
  participant O as other modules
  participant U as Banned person
  S->>A: POST /v1/admin/bans {userId, reason}
  A->>P: insert ban, audit, user.banned.v1
  P-->>I: revoke all sessions, block email and phone
  P-->>O: matching, radar, gossip, clubs go quiet
  U->>I: sign in (OTP)
  I-->>U: ACCOUNT_BANNED + appealToken (30 min)
  U->>A: POST /v1/appeals {token, statement}
  S->>A: POST /v1/admin/appeals/{id}/decision {overturned}
  A->>P: liftBan → user.unbanned.v1
```

## 5. Full code flow

**Feature restrictions** (`apps/api/src/modules/safety/application/restrictions.js`):

1. Staff: `POST /v1/admin/restrictions` → `create` (feature `radar`, `gossip`, `search` or
   `events_host`, a reason, an optional end date). It writes `safety.feature_restrictions`, the
   audit entry and **`feature.restricted.v1`** in one transaction.
2. Automatic: modules call `safety.restrictions.autoRestrict` with a trigger. These wait in a
   **review queue** until a moderator keeps (`POST /v1/admin/restrictions/{id}/review` → `keep`) or
   lifts them (`POST /v1/admin/restrictions/{id}/lift` → `lift`, **`feature.restriction_lifted.v1`**).
   The reports behind a radar restriction are in `safety.feature_restriction_reports`.
3. Every feature checks `restrictedAmong(userIds, feature)` on each request (for example
   `refuseIfRestricted` in radar, gossip and search). A restricted radar user is also switched
   off at once, because radar consumes `feature.restricted.v1`.
4. The retention job (`safety.retentionTick`, `7 4 * * *`) lifts expired restrictions
   (`liftExpired`) and deletes finished ones after 30 days.

**Bans** (`apps/api/src/modules/safety/application/moderation.js`):

5. Staff: `POST /v1/admin/bans` → `createBan`, or the `ban` action on a report
   ([feature 27](27-reports-and-warnings.md)). An end date in the past → `VALIDATION_FAILED` "The
   ban must end in the future.". An active ban already → `CONFLICT`. It inserts into `safety.bans`,
   audits and emits **`user.banned.v1`**.
6. **Consumers of `user.banned.v1`:**
   - identity `makeOnUserBanned` (`apps/api/src/modules/identity/application/ban.js`): revokes every
     session (`revokeAllForUser`), announces it so open sockets close, and adds the email and phone
     **HMACs** (keyed fingerprints that cannot be turned back into the address) to
     `identity.banned_emails`, so the person cannot sign up again.
   - matching ends their matches, radar and gossip "go quiet" (`onUserGoneQuiet`), clubs
     `onUserBanned` ends their roles.
7. **Signing in while banned:** in `apps/api/src/modules/identity/application/verify-otp.js`, after
   a correct code, a banned account gets `ACCOUNT_BANNED` with an **appeal-only token** in
   `details.appealToken`. Only a hash of it is stored (`identity.appeal_tokens`), and it lasts 30
   minutes.
8. **Lift:** `POST /v1/admin/bans/{id}/lift` → `liftBan` audits `ban.lift` and emits
   **`user.unbanned.v1`**. Matches stay ended. On unban, safety also deletes the stored face
   template where needed, and gossip `onUserUnbanned` un-hides their posts when nothing else holds them (`unhideIfClear`).

**Appeals** (`apps/api/src/modules/safety/application/cases.js`):

9. `POST /v1/appeals` → `safety.submitAppeal` (a public route with an IP rate limit, `limitIp`).
   `appealant` turns the token into a user (`identity.resolveAppealToken`). A bad or expired token
   → `SECURITY_LINK_INVALID`. One appeal per ban (`APPEAL_EXISTS`). Stored in `safety.appeals`.
10. `POST /v1/appeals/status` → `safety.getAppealStatus` returns `pending`, `upheld`,
    `overturned` or `none`.
11. Staff: `GET /v1/admin/appeals` and `POST /v1/admin/appeals/{id}/decision` → `decideAppeal`.
    `overturned` calls `liftBan`. Web: `apps/web/src/pages/appeal/AppealPage.jsx` with `useAppeal`
    (`packages/features-core/src/safety/index.js`).

## 6. Data flow with fake examples

Sign-in answer for a banned account:

```json
{
  "error": {
    "code": "ACCOUNT_BANNED",
    "message": "This account has been suspended.",
    "details": { "appealToken": "fake-appeal-token" },
    "requestId": "req-1…"
  }
}
```

Appeal: `POST /v1/appeals { "token": "fake-appeal-token", "statement": "I think this was a
mistake because…" }` → `{ "appealId": "a-1…", "status": "pending" }`.

## 7. Tables and Redis keys

`safety.bans`, `safety.appeals`, `safety.feature_restrictions`,
`safety.feature_restriction_reports`, `identity.banned_emails`, `identity.appeal_tokens`,
`identity.auth_sessions` (revoked) and `admin.audit_log`. Redis: the appeal IP rate limit and the
session revocation messages.

## 8. External services

None.

## 9. Security checks and limits

- A ban signs the person out everywhere at once and blocks the same email and phone.
- Restrictions stop one feature only and never tell the person why.
- Automatic restrictions always go to a moderator to keep or lift.
- The appeal token is single-purpose, hashed and lasts 30 minutes. One appeal per ban.
- Every ban, lift, restriction and decision is audited in the same transaction.

## 10. What can go wrong

| Problem            | Code                    | User sees                           |
| ------------------ | ----------------------- | ----------------------------------- |
| Banned             | `ACCOUNT_BANNED`        | "This account has been suspended."  |
| Restricted         | `FEATURE_RESTRICTED`    | The feature is not available        |
| Old appeal link    | `SECURITY_LINK_INVALID` | Ask to sign in again for a new link |
| Second appeal      | `APPEAL_EXISTS`         | "You have already appealed"         |
| Ban already active | `CONFLICT`              | (admin app)                         |

## 11. Tests that cover it

- `apps/api/test/modules/safety/restrictions.test.js` and
  `apps/api/test/modules/phase10/admin.integration.test.js`.
- `apps/api/test/modules/phase15a/safety-cases.integration.test.js` and
  `apps/api/test/modules/phase15a/hardening.integration.test.js` (appeals).
- `apps/api/test/modules/phase27/admin-roles.integration.test.js` (who may do what).
- The feature tests for each automatic restriction (radar, gossip and search).

## 12. Summary

1. A ban suspends the account. A restriction stops one feature.
2. `user.banned.v1` signs the person out and blocks their email and phone.
3. Automatic restrictions wait for a moderator.
4. A banned person gets a 30-minute token for one appeal.
5. Overturning an appeal lifts the ban, and everything is audited.
