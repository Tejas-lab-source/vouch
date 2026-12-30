# Security and privacy

> New word? See the [glossary](07-glossary.md). All pages: [guide index](README.md).

This page explains, in one place, how Vouch protects accounts and personal data. Each part links to
the feature page that shows the full code flow.

All values below are **code defaults** from `packages/contracts/src/env.js`. Production can change
them through environment variables, and I cannot see production (Not confirmed).

## 1. Login tokens

A **token** is a signed piece of text that proves who you are, like a stamped wristband at a
concert. The server can check the stamp without asking the database.

| Token                | Lasts      | Where it lives                                                                                                                      | Used for                         |
| -------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Access token (user)  | 15 minutes | Memory of the app                                                                                                                   | Every API request and the socket |
| Refresh token (user) | 30 days    | Web: an httpOnly cookie sent only to `/v1/auth/refresh`. Mobile: the secure store (`apps/mobile/src/shared/lib/secure-storage.js`). | Getting a new access token       |
| Access token (staff) | 60 minutes | Memory of the admin app only                                                                                                        | Admin routes                     |

How it works in code:

1. The access token lasts `ACCESS_TOKEN_TTL_MS` (`apps/api/src/modules/identity/domain/session.js`). Tokens are **JWTs** (JSON Web Tokens) signed with **EdDSA** keys from `JWT_SIGNING_KEYS`. The
   active key is `JWT_ACTIVE_KID`. Old keys still verify for `RETIRED_KEY_GRACE_MS` (15 minutes),
   so keys can be changed without signing everyone out.
2. `createTokenVerifier` (`apps/api/src/platform/auth.js`) checks the signature, the issuer
   (`vouch`), the audience and the expiry time.
3. The **audience** says who the token is for: `vouch:user` or `vouch:admin` (`AUDIENCE`). A user
   token cannot open an admin route, and an admin token cannot open a user route.
4. `authHooks` runs in two parts. `authenticate` reads the token first. `enforce` rejects the
   request later, after the global rate limit has counted it. So an attacker with bad tokens is
   still rate limited by IP.
5. Every user token carries a session id (`sid`). `apps/api/src/platform/session-liveness.js` checks
   that the session is still live, cached in Redis for `SESSION_REVOCATION_CACHE_SECONDS` (60). So
   signing out works within seconds, not after 15 minutes.
6. Refresh tokens **rotate**: each use gives a new one. If an old one is used again, the whole
   family is revoked, because that means it was stolen. A retry within
   `REFRESH_REUSE_GRACE_SECONDS` (30) is allowed.
7. `SESSIONS_MAX` is 1, so a new sign-in signs out the other device (`signed_in_elsewhere`).
   `LOGIN_ALERTS` (on) sends an email and push for a new device.

See [feature 04](features/04-sign-in-and-sessions.md) and [feature 34](features/34-admin-console.md).

## 2. Encryption and hashing

**Encryption** scrambles data so only someone with the key can read it, like a locked box.
**Hashing** turns data into a fixed fingerprint that cannot be turned back, like a fingerprint
that identifies a person but is not the person.

| Data                                                       | How it is kept                                              | Code                                                        |
| ---------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------- |
| Email and phone (contact copy)                             | Sealed with AES-256-GCM                                     | `createPiiCrypto` in `apps/api/src/platform/pii-crypto.js`  |
| Email and phone (for lookups)                              | HMAC with `EMAIL_HMAC_SECRET` and `PHONE_HMAC_SECRET`       | identity module                                             |
| Verification images (reference photo, ID card, best frame) | Sealed, in a private bucket                                 | `apps/api/src/modules/safety/application/path2.js`          |
| Refresh tokens                                             | Only a hash is stored (`identity.auth_sessions.token_hash`) | identity module                                             |
| Admin passwords                                            | scrypt hash                                                 | `apps/api/src/modules/admin/adapters/crypto/node-crypto.js` |
| Radar private places                                       | Keyed hashes (HMAC)                                         | radar module                                                |

Important details of `createPiiCrypto`:

- Each value has a random 12-byte IV (a one-time starting value) and an **AAD** (extra data that
  binds the sealed value to its owner and purpose). A value copied onto another row will not open.
- The stored format starts with a key id, so keys can be rotated. Retired keys still decrypt.
- Business code never decrypts directly. It must give a purpose from `PII_PURPOSES` (for example
  `login_alert`, `appeal`, `lawful_request`, `verification_review`, `user_export`). Each
  decryption writes a row in `platform.pii_access_log` (`logPiiAccess`) in the same transaction.
- In production `PII_ENCRYPTION_KEY` is required. Without it, a development key is used.

## 3. Face data

Face data is the most sensitive data in Vouch. It is used only on the face sign-up path
([feature 02](features/02-sign-up-face-check.md)) and for ID checks
([feature 03](features/03-id-card-verification.md)).

| Data                | Stored where                                                               | Form                          |
| ------------------- | -------------------------------------------------------------------------- | ----------------------------- |
| Live camera video   | Sent straight to AWS Rekognition                                           | Not stored by Vouch           |
| Reference photo     | Private bucket `verification/ref/…`                                        | Sealed                        |
| Best liveness frame | Private bucket `verification/frames/…`, deleted later                      | Sealed                        |
| Face template       | AWS face collection (`IndexFaces`), only its id in `safety.face_templates` | A number vector, not an image |

Rules from the code:

- A separate **biometric consent** is required (`POST /v1/me/consents/biometric`). It is a purpose
  of its own in `identity.consents`.
- Withdrawing it (`DELETE /v1/me/consents/biometric`) emits `user.biometric_withdrawn.v1`.
  `onBiometricWithdrawn` in `apps/api/src/modules/safety/application/path2.js` deletes the face
  template, reference photo and face checks. Under a legal hold nothing is deleted until the hold
  is released.
- Duplicate faces, banned faces and possible minors are **never decided automatically**. A
  moderator decides ([feature 35](features/35-admin-verification-queues.md)).
- There is a service-wide daily cap (`FACE_DAILY_CAP`, default 200), plus limits per device and per
  IP. They fail closed: if Redis is down, face checks stop.

## 4. Rate limits

A **rate limit** stops someone from doing the same thing too often, like a shop allowing only
five free samples per person.

There are two kinds:

1. **Global** limits for every request (`@fastify/rate-limit`, registered in
   `apps/api/src/platform/http.js`). The key is the user id when signed in, or the IP otherwise
   (`rateLimitKey`).
2. **Use-case** limits (`createRateLimiter` in `apps/api/src/platform/rate-limit.js`). They use a
   fixed window in Redis (`platform:rl:{key}`). Most fail **open** (allowed and logged if Redis is
   down). Sensitive ones fail **closed** (refused with `TEMPORARILY_UNAVAILABLE`): email and phone codes, face checks and admin login.

| Setting                              | Default                                | What it limits                                         |
| ------------------------------------ | -------------------------------------- | ------------------------------------------------------ |
| `RATE_LIMIT_USER_MINUTE`             | 300                                    | All requests per signed-in user per minute             |
| `RATE_LIMIT_IP_MINUTE`               | 1000                                   | Unauthenticated or rejected requests per IP per minute |
| `RATE_LIMIT_OTP_EMAIL_DAY`           | 10                                     | Codes per email per day                                |
| `RATE_LIMIT_OTP_IP_HOUR`             | 300                                    | Codes per IP per hour                                  |
| `RATE_LIMIT_OTP_DEVICE_HOUR`         | 5                                      | Codes per device per hour                              |
| `RATE_LIMIT_REFRESH_SESSION_HOUR`    | 60                                     | Token refreshes per session family per hour            |
| `RATE_LIMIT_MESSAGES_MINUTE`         | 60                                     | Chat messages per user per minute                      |
| `RATE_LIMIT_PHONE_OTP_HOUR` / `_DAY` | 3 / 6                                  | SMS codes per phone                                    |
| `RATE_LIMIT_SIGNUP_PHONE_IP_HOUR`    | 10                                     | Phone sign-ups per IP per hour                         |
| Admin login                          | 20 per IP, 5 per email, per 15 minutes | Staff sign-in attempts                                 |

Each feature page lists its own extra limits in section 9.

## 5. Permissions

There are four layers, from outside to inside:

1. **Who you are:** the token audience (user or staff) and, for staff, MFA (`amr` includes `mfa`).
   Optional `ADMIN_IP_ALLOWLIST` restricts staff routes to set IPs.
2. **Your role (staff only):** `moderator` or `admin`. Each admin use case is wrapped in `reader`
   or `action` with the role it needs, and `GET /v1/admin/panels` lists only the panels allowed.
3. **Your account state (users):** a `pending_review` token can use only a few routes. Banned or
   restricted users get `FEATURE_RESTRICTED` or a ban answer
   ([feature 28](features/28-bans-restrictions-appeals.md)).
4. **The database role:** each module's code runs inside a transaction that starts with
   `SET LOCAL ROLE vouch_<module>` (`apps/api/src/platform/db.js`). That role can only touch its
   own schema, plus shared read views (`vouch_views`). The roles are made in
   `apps/api/migrations/platform/20261121000100_platform_roles.sql`. So a bug in the chat module
   cannot read the identity tables.

Who can see a profile is decided by one rule, `profileView`, used everywhere
([feature 11](features/11-profile-privacy.md)). Blocks hide both people from each other everywhere
([feature 26](features/26-blocks.md)).

## 6. Other protections

- **Logs** hide tokens, passwords, emails, OTP codes and message bodies (`REDACT_PATHS` in
  `apps/api/src/platform/logger.js`).
- **Location, Gossip and Search** routes drop the whole request body and query from logs and Sentry
  (`apps/api/src/platform/radar-privacy.js`). Raw positions are never stored.
- **HTTP headers:** `helmet` adds safe headers, and CORS only allows the origins in `CORS_ORIGINS`
  (empty by default).
- **Turnstile** stops bots from asking for sign-in codes.
- **Audit log:** every staff change writes `admin.audit_log` in the same transaction as the change.
- **Validation:** every request and event is checked with **zod** schemas from
  `packages/contracts`, so bad input is refused at the edge.

## 7. Data retention and deletion

| What                             | Kept for (default)                           |
| -------------------------------- | -------------------------------------------- |
| Outbox events                    | 7 days                                       |
| Inbox rows                       | 30 days (discovery 7)                        |
| Deletion tasks                   | 90 days                                      |
| Staff audit entries              | 2 years                                      |
| Retained contacts after deletion | `LEGAL_RETENTION_DAYS`, 180 days             |
| Interaction tracking             | `INTERACTIONS_RETENTION_DAYS`, 180 days      |
| Chat messages in open chats      | forever, unless `CHAT_RETENTION_DAYS` is set |

Account deletion is explained in [feature 29](features/29-account-deletion-and-export.md), and legal
holds in [feature 30](features/30-grievances-and-lawful-requests.md).
