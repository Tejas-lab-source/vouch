# Feature 34 · Admin console (sign-in, panels, users, flags, audit log)

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

The admin console is a separate web app (`apps/admin`) for staff. Staff sign in with an email,
a password and a 6-digit code from an authenticator app. They then see the **panels** (screens)
their role allows: report queues, user lookup, **feature flags** (on/off switches for features)
and the **audit log** (a list of every staff action).

## 2. Status and flag

**Status: Working.** No flag. There are two roles: **moderator** and **admin**. Some panels are
admin-only, for example flags, the audit log, overdue deletions and lawful requests. Code
defaults: `ADMIN_TOKEN_TTL_MINUTES` 60 and `ADMIN_IP_ALLOWLIST` empty (any network). Staff
accounts are made only by the script `apps/api/scripts/admin-create.js` (`npm run admin:create`).
There is no sign-up route.

## 3. What the user sees

1. The login page (`apps/admin/src/pages/login/LoginPage.jsx`) asks for email, password and the
   6-digit code.
2. After signing in, a sidebar lists the panels for their role, grouped by module.
3. **User lookup:** type a public user id to see the account's status, verification, profile
   state and ban history, with a "Ban" action.
4. **Flags** (admins only): a list of every flag with its current value, and a switch to change
   it. The apps update within moments.
5. **Audit log** (admins only): who did what and when.
6. After 60 minutes, or on any "401" answer, they are signed out and must sign in again.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant S as Staff browser
  participant A as API admin
  participant R as Redis
  participant P as Postgres
  participant W as Sockets
  S->>A: POST /v1/admin/auth/login {email, password, totp}
  A->>A: IP allowlist check
  A->>R: rate limits (IP 20 and email 5 per 15 min)
  A->>P: find staff by email HMAC, check password and TOTP
  A->>P: insert admin session and audit admin.login
  A-->>S: admin token (in memory only)
  S->>A: GET /v1/admin/panels
  A-->>S: panels for this role
  S->>A: PUT /v1/admin/flags/{key}
  A->>P: store flag and audit flag.put
  A->>R: clear the flag cache
  A->>W: broadcast config.changed
```

## 5. Full code flow

**Sign-in** (`apps/api/src/modules/admin/application/admin.js`, use case `admin.login`):

1. `apps/admin/src/features/admin-auth/staff-session.js` → `createStaffSession` → `login` posts
   to `POST /v1/admin/auth/login`.
2. If `ADMIN_IP_ALLOWLIST` is set and the IP is not on it → `IP_NOT_ALLOWED`.
3. Rate limits: `admin:login:ip:{ip}` (20 per 15 minutes) and `admin:login:email:{hmac}` (5 per
   15 minutes). The email is never stored as plain text. It is an **HMAC** (a keyed fingerprint),
   in `admin.admin_users.email_hmac`.
4. `crypto.verifyPassword` checks the **scrypt** hash (a slow password hash,
   `apps/api/src/modules/admin/adapters/crypto/node-crypto.js`). It always runs, even for an
   unknown email, so timing reveals nothing.
5. `verifyTotp` (`apps/api/src/modules/admin/domain/totp.js`) checks the 6-digit **TOTP** code (a
   code from an authenticator app that changes every 30 seconds). The secret is stored encrypted
   with `ADMIN_TOTP_KEY` (AES-256-GCM). A code is accepted only once: its step must be newer than
   the last one used.
6. Any failure → `UNAUTHENTICATED` "The email, password or code is wrong." (the same for every
   cause).
7. In one transaction: insert into `admin.sessions`, sign the token (`tokens.sign`, from
   `createAdminTokenSigner` in `apps/api/src/modules/admin/adapters/wiring.js`: audience
   `vouch:admin`, `amr` [pwd, otp, mfa], the role, `sid` and 60 minutes), and audit `admin.login`.
8. The admin app keeps the token **in memory only**, never in storage. There is no refresh token.

**Every admin request:**

9. `reader(name, role, run)` (read-only) or `action(name, role, run)` (changes, with an audit
   trail) calls `staffOf`. It checks that the staff account is `active`, that the session in
   `admin.sessions` is live (not revoked or expired), and that the role is enough. Otherwise
   `UNAUTHENTICATED` or `FORBIDDEN`.
10. `POST /v1/admin/auth/logout` → `admin.logout` revokes the session, so the token stops working
    at once.

**Panels:**

11. Each module's manifest has `admin.panels`. `apps/api/src/platform/registry.js` collects them.
    `GET /v1/admin/panels` → `listPanels` returns only the panels whose `roles` include the staff
    member's role, parsed with `AdminPanel`. The admin module's own panels are in
    `apps/api/src/modules/admin/adapters/admin/panels.js` (user lookup, deletions, flags, audit
    log).
12. `apps/admin/src/pages/panels/PanelsPage.jsx` draws each panel generically, using
    `apps/admin/src/shared/lib/panels.js` (`getPath` reads a value like `evidence.note` from a
    row).

**User lookup:**

13. `apps/admin/src/features/user-lookup/UserLookup.jsx` → `adminGetUser` →
    `GET /v1/admin/users/{userId}` → `getUser`. It collects identity facts, profile status and
    visibility, search discoverability, discovery settings and verification facts.

**Flags:**

14. `GET /v1/admin/flags` → `listFlags` lists stored flags, plus every flag in
    `apps/api/src/platform/flag-registry.js` that has no stored row yet, with its code default.
15. `apps/admin/src/features/flag-toggle/FlagToggle.jsx` → `adminPutFlag` →
    `PUT /v1/admin/flags/{key}` → `putFlag`: stores the flag (`stores.flags.put`), audits
    `flag.put` in the same transaction, calls `flags.invalidate()` and broadcasts
    `config.changed` to all sockets. The apps then reload `/v1/config`
    ([feature 36](36-app-config.md)).

**Audit log:**

16. `GET /v1/admin/audit-log` → `listAuditLog` pages through `admin.audit_log` and adds staff
    names. Every audited change from any module arrives here through `recordAudit` and the event
    `audit.recorded.v1`. The nightly `admin.retentionTick` (`19 4 * * *`) deletes entries older than 2 years and
    expired sessions.

## 6. Data flow with fake examples

```json
{ "email": "mod1@example.com", "password": "correct horse battery staple", "totp": "123456" }
```

Answer:

```json
{
  "accessToken": "eyJ…",
  "expiresAt": "2027-01-04T11:00:00.000Z",
  "admin": { "displayName": "Mod One", "role": "moderator" }
}
```

`PUT /v1/admin/flags/gossip.v1` with `{ "enabled": true, "rules": [] }` → the flag row, and an
audit entry `{ "action": "flag.put", "targetType": "flag", "targetId": "gossip.v1",
"details": { "enabled": true, "rules": 0 } }`.

## 7. Tables and Redis keys

`admin.admin_users`, `admin.sessions`, `admin.audit_log`, `platform.feature_flags` and the module tables
that each panel reads. Redis: `admin:login:ip:{ip}`, `admin:login:email:{hmac}` and the flag cache.

## 8. External services

None for sign-in. Panels may show data from other services, such as sealed images.

## 9. Security checks and limits

- Three factors: email, password and TOTP. The TOTP code cannot be reused.
- Same error for every failure. The password check always runs.
- Optional IP allowlist. Login rate limits by IP and by email.
- Token audience `vouch:admin` (user tokens are refused), 60 minutes, in memory only, with a
  session check on every request. Logout revokes it at once.
- Role checks on the server: panels are filtered, and every use case states its role.
- Every change is audited in the same transaction.

## 10. What can go wrong

| Problem                          | Code              | Staff sees                                   |
| -------------------------------- | ----------------- | -------------------------------------------- |
| Wrong email, password or code    | `UNAUTHENTICATED` | "The email, password or code is wrong."      |
| Network not allowed              | `IP_NOT_ALLOWED`  | "Access from this network is not allowed."   |
| Too many tries                   | `RATE_LIMITED`    | "Try again later"                            |
| Moderator opens an admin panel   | `FORBIDDEN`       | Not shown in the sidebar, refused by the API |
| Token expired or session revoked | `UNAUTHENTICATED` | Signed out, back to login                    |

## 11. Tests that cover it

- `apps/api/test/modules/phase10/admin.integration.test.js` and
  `apps/api/test/modules/phase14/sessions.integration.test.js` (login, logout, revocation).
- `apps/admin/test/App.test.jsx`, `apps/admin/test/panels.test.jsx` and
  `apps/admin/test/flag-toggle.test.jsx`.

## 12. Summary

1. Staff sign in with email, password and a one-time TOTP code.
2. The token lasts 60 minutes, stays in memory and is checked against a live session.
3. Panels come from every module and are filtered by role.
4. Admins can change flags, and the apps update at once through `config.changed`.
5. Every staff change is written to the audit log.
