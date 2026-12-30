# Feature 04 · Sign-in and sessions

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

A returning member signs in with the same email and code flow as sign-up. After that the app stays
signed in with two tokens: a short **access token** (15 minutes) sent with each request, and a long
**refresh token** (30 days) used to get new access tokens. By default only one device can be signed
in at a time. A new device triggers a login alert with a "this wasn't me" link.

Real-life example: an access token is a day pass for a gym. The refresh token is your membership
card, which you show at the desk to get a new day pass.

## 2. Status and flag

**Status: Working.** No flag. Settings (code defaults):

| Setting                            | Default | Meaning                                                                           |
| ---------------------------------- | ------- | --------------------------------------------------------------------------------- |
| `SESSIONS_MAX`                     | 1       | Live sign-ins per account. A new sign-in ends older ones (`signed_in_elsewhere`). |
| `LOGIN_ALERTS`                     | `true`  | Email and push on a sign-in from a new device.                                    |
| `SESSION_REVOCATION_CACHE_SECONDS` | 60      | How long "session is live" is cached in Redis.                                    |
| `REFRESH_REUSE_GRACE_SECONDS`      | 30      | A retried refresh within this time is not treated as theft.                       |
| `RATE_LIMIT_REFRESH_SESSION_HOUR`  | 60      | Refreshes per session family per hour.                                            |

## 3. What the user sees

1. On `/sign-in` they type their email, then the code (as in
   [feature 01](01-sign-up-college-email.md)). No details form appears: the account exists.
2. They land on the home screen.
3. If another phone or browser was signed in, that device is signed out at once and its sign-in
   screen says "You signed in on another device" (`auth.signedInElsewhere`).
4. If this is a new device, they get an email and a push "New sign-in to your account". The email
   has a "This wasn't me" link that signs out everywhere.
5. Reloading the page keeps them signed in (a silent refresh from the cookie).
6. In **Settings** they can "Sign out" or "Sign out on all devices".

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant W as Web app
  participant A as API
  participant R as Redis
  participant P as Postgres
  participant O as Old device (socket)
  W->>A: POST /v1/auth/verify (existing account)
  A->>P: insert device and session, revoke older families
  A->>R: identity:revoked:fam:{old} (20 min)
  A->>O: socket auth.revoked
  A-->>W: tokens + cookie
  Note over W,A: 15 minutes later
  W->>A: GET /v1/... (expired access token)
  A-->>W: 401 UNAUTHENTICATED
  W->>A: POST /v1/auth/refresh (cookie)
  A->>P: rotate: new session row, old marked replaced
  A-->>W: new tokens + new cookie
  W->>A: retry the GET
```

## 5. Full code flow

### Signing in

1. The client steps are the same as feature 01, steps 1–15.
2. **`apps/api/src/modules/identity/application/verify-otp.js` → `makeVerifyOtp`**, existing
   account branch:
   - `status === 'deleted'` → `FORBIDDEN` "This account is being deleted."
   - `status === 'banned'` → an appeal-only token (30 minutes, hash in `identity.appeal_tokens`) and
     `ACCOUNT_BANNED` with `details.appealToken`. The web form sends them to `/appeal`
     ([feature 28](28-bans-restrictions-appeals.md)).
   - A college-email account whose domain was removed from the list → `EMAIL_DOMAIN_NOT_ALLOWED`.
   - In one transaction: if the account has no encrypted email yet, `setEmailEnc`; then `signIn`.
3. **`apps/api/src/modules/identity/application/sign-in.js` → `signIn`**
   - `crypto.hmacInstall(userId, installId)` → is this a known device (`devices.findByInstall`)?
   - Known → `devices.touch`; new → `devices.insert` (`identity.devices`).
   - `startSession` (`application/sessions.js`) → a row in `identity.auth_sessions` with a new
     `family_id` and the refresh token hash.
   - `sessions.revokeOlderFamilies(userId, familyId, SESSIONS_MAX, now, 'signed_in_elsewhere')`.
   - Emits `user.signed_in.v1` (with `newDevice`).
   - For a new device with alerts on: a single-use `not_me` row in `identity.security_actions`.
4. **`afterSignIn`** (after the commit):
   - `revocations.announce(revokedFamilies, 'signed_in_elsewhere')`
     (`apps/api/src/modules/identity/adapters/revocations/announce.js`): writes
     `identity:revoked:fam:{familyId}` (via `markFamiliesRevoked` in
     `apps/api/src/platform/session-liveness.js`) and calls `sockets.revokeFamilies`, which sends
     `auth.revoked` to the old device's socket room `fam:{familyId}`.
   - `email.sendLoginAlert` with a link `/security/not-me#token=…`. A failure is only logged.
5. **Push:** the notifications consumer `onUserSignedIn`
   (`apps/api/src/modules/notifications/application/consumers.js`) queues the template
   `security.new_sign_in` when `newDevice` is true ([feature 25](25-notifications.md)).

### Every signed-in request

6. **`apps/api/src/platform/auth.js` → `authHooks` → `authenticate`** (Fastify `onRequest`):
   - Reads `Authorization: Bearer …`. Public routes skip this.
   - `verifier.verify(token, AUDIENCE.USER)` checks the EdDSA signature and audience
     `vouch:user` (`createTokenVerifier`). A retired signing key is still accepted for 15 minutes
     (`RETIRED_KEY_GRACE_MS`).
   - **`assertLive`** → `createSessionLiveness(...).check`: one Redis MGET of the family's
     revocation marker and `identity:live:{sessionId}`. A marker → refused (`SIGNED_IN_ELSEWHERE`
     or `UNAUTHENTICATED`). A cached "live" → OK. Otherwise ask Postgres and cache "live" for
     `SESSION_REVOCATION_CACHE_SECONDS`. If Redis is down, it asks Postgres.
   - A `pendingReview` token on a route without `allowPendingReview` → `ACCOUNT_PENDING_REVIEW`.
   - `enforce` (`preValidation`) throws the saved error.

### Refreshing

7. **Client:** `packages/api-client/src/client.js` → `createApiClient` → `call`: on
   `UNAUTHENTICATED` it calls `tokens.refresh()` **once** for all waiting calls (single flight) and
   retries. `packages/api-client/src/index.js` → `createSession` → `refresh` → `refreshNow` calls
   `POST /v1/auth/refresh` (cookie on web, body on mobile) and `accept`s the new pair. If the server
   says the session is over, `end(reason)` signs the app out and remembers why.
8. **On page load:** `apps/web/src/app/App.jsx` → `SessionRestore` calls `session.refresh()` once,
   so a signed-in user does not see the sign-in screen flash.
9. **Server: `apps/api/src/modules/identity/application/refresh.js` → `makeRefresh`**
   - Finds the session by token hash (row lock). None → `REFRESH_TOKEN_INVALID`.
   - `judgeRefresh` (`domain/session.js`) returns `valid`, `retry`, `reused`, `revoked` or
     `expired`.
   - **`reused`** (an old token used again after its replacement) → the whole family is revoked
     (`reuse_detected`) → `REFRESH_TOKEN_REUSED`. This is theft detection.
   - `revoked` with reason `signed_in_elsewhere` → `SIGNED_IN_ELSEWHERE`.
   - Banned user → `ACCOUNT_BANNED`.
   - Rate limit `identity:refresh:family:{familyId}`.
   - `startSession` in the same family; `markRotated` the old one; `devices.touch`.
   - `tokenPair` with fresh `pendingReview` and `studentVerified` claims.
   - Route `deliverTokens` sets the new cookie.

### Signing out

10. **`packages/features-core/src/settings/index.js`** (`useAccountActions`, used by
    `apps/web/src/features/account/AccountActions.jsx`):
    - "Sign out" → `logout` (`POST /v1/auth/logout`), then the session ends locally.
    - "Sign out on all devices" → `listDevices` (`GET /v1/me/devices`) and `revokeDevice`
      (`DELETE /v1/me/devices/{id}`) for each other device.
11. **`apps/api/src/modules/identity/application/devices.js` → `makeDeviceUseCases`**: `logout`
    revokes the current session family; `revokeDevice` revokes a device and its sessions; both
    call `revocations.announce`.
12. **"This wasn't me":** `/security/not-me` (`NotMePage`) posts the token from the link to
    `POST /v1/auth/security/not-me`. **`application/security.js` → `makeSecurityNotMe`**: rate
    limit `identity:not-me:ip:{ip}` (20 an hour, fail closed), finds the unused, unexpired `not_me`
    action by hash, marks it used, sets `setSecurityReverify` and revokes **all** sessions
    (`security`). A bad or reused link → `SECURITY_LINK_INVALID`.

### Adding a phone number (signed in)

13. `POST /v1/auth/phone/otp` and `POST /v1/auth/phone/verify`
    (`apps/api/src/modules/identity/application/phone.js`) let a signed-in member verify a phone
    (used by the Path 2 steps in features 02 and 03). Limits: `identity:sms:phoneHour`,
    `phoneDay` and `identity:sms:user:{userId}`.

## 6. Data flow with fake examples

```http
POST /v1/auth/refresh
Cookie: vouch_refresh=fake-refresh-token

{ "tokenTransport": "cookie" }
```

```json
{
  "tokens": {
    "accessToken": "eyJ…fake",
    "accessTokenExpiresAt": "2026-12-30T10:30:00.000Z",
    "refreshTokenExpiresAt": "2027-01-29T10:15:00.000Z"
  }
}
```

The access token is a JWT made by `apps/api/src/modules/identity/adapters/tokens/jose-issuer.js`.
Its claims: `sub` (the internal user id), `sid` (session id), `fid` (session family), `pr: true`
while the account waits for review, and `sv` (student verified).

## 7. Tables and Redis keys

`identity.users`, `identity.devices`, `identity.auth_sessions`, `identity.security_actions`,
`identity.appeal_tokens`; Redis `identity:revoked:fam:{familyId}` (20 min),
`identity:live:{sessionId}` (60 s), `platform:rl:identity:refresh:family:*`,
`platform:rl:identity:not-me:ip:*`; socket rooms `user:{id}` and `fam:{familyId}`.

## 8. External services

Resend (login alert email), Expo push (login alert push). If either is down the sign-in still
works; the alert is only logged as not sent.

## 9. Security checks and limits

- Refresh tokens rotate on every use; reusing an old one revokes the family.
- Only hashes of refresh tokens are stored; the web cookie is httpOnly, Secure, SameSite=Strict
  and only sent to `/v1/auth/refresh`.
- Sign-out is effective within seconds on every process (Redis markers) and even if Redis is down
  (Postgres check after the cache expires).
- Single login by default; old sockets are kicked.
- Admin tokens (`vouch:admin`) cannot be used on user routes, and the other way round.

## 10. What can go wrong

| Problem                    | Code                     | User sees                                      |
| -------------------------- | ------------------------ | ---------------------------------------------- |
| Signed in elsewhere        | `SIGNED_IN_ELSEWHERE`    | `auth.signedInElsewhere` on the sign-in screen |
| Banned                     | `ACCOUNT_BANNED`         | `auth.signedOutBanned` / appeal page           |
| Token theft detected       | `REFRESH_TOKEN_REUSED`   | Signed out                                     |
| Cookie missing or expired  | `REFRESH_TOKEN_INVALID`  | Sign-in screen                                 |
| Bad "not me" link          | `SECURITY_LINK_INVALID`  | `security.notMe.invalid`                       |
| Account waiting for review | `ACCOUNT_PENDING_REVIEW` | Sent to `/verify`                              |

## 11. Tests that cover it

- `apps/api/test/modules/identity/domain.test.js`: "refresh-token rules", "grace window for
  retried refreshes", "what a signed-out device is told (ADR 0031)".
- `apps/api/test/modules/identity/identity.integration.test.js`: "reusing a rotated refresh token
  … revokes the whole family", "a retry within the 30 s grace window …", "web transport: the
  refresh token is an httpOnly, Secure, SameSite=Strict cookie …", "logout, a second device, remote
  sign-out and push-token registration".
- `apps/api/test/modules/identity/use-cases.test.js`: "a new sign-in ends the previous one
  (SESSIONS_MAX=1) and announces it", "\"this wasn't me\" signs out everywhere once …".
- `apps/api/test/modules/phase14/security.integration.test.js`.

## 12. Summary

1. Sign-in reuses the email code flow; the account already exists.
2. `signIn` records the device, starts a session family and ends older sign-ins.
3. Every request checks the token signature and, via Redis, that the session is still live.
4. The client refreshes once on a 401; refresh tokens rotate and reuse is treated as theft.
5. New devices get an alert with a one-time "this wasn't me" link that signs out everywhere.
