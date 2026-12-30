# Feature 01 · Sign-up with a college email

> This is the **quality example** for every feature page. Each page uses the same 12 sections.
> If a word is new to you, look it up in the [glossary](../07-glossary.md).

## 1. What it does

A student types their college email address. Vouch emails them a 6-digit code. They type the code,
add their birth date, graduation year and consent, and an account is created. Only email domains
on the college list (for example `fakecollege.edu.in`) are accepted, so every member is a real
student at a listed college.

## 2. Status and flag

**Status: Working.** This is the main way to join. It has no on/off flag of its own.

Things that change how it behaves:

| Setting                    | Kind                      | Code default                                                                   | What it changes                                                                                |
| -------------------------- | ------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `beta.invite_only`         | Feature flag, per college | off                                                                            | When on for a college, a new student also needs an invite code.                                |
| `onboarding.v2`            | Feature flag              | off                                                                            | When on, the sign-up form also asks for the first name and shows "Verified as a student of …". |
| `SIGNUP_REQUIRE_GRAD_YEAR` | Env setting               | `true`                                                                         | The graduation year must be given and must still be ahead.                                     |
| `EMAIL_PROVIDER`           | Env setting               | `console`                                                                      | `console` writes the code to the server log (development). `resend` sends a real email.        |
| `CAPTCHA_PROVIDER`         | Env setting               | `dev`                                                                          | `dev` accepts every check. `turnstile` asks Cloudflare.                                        |
| `RATE_LIMIT_OTP_*`         | Env settings              | 3 per 15 min, 10 per day per email, 300 per hour per IP, 5 per hour per device | How many codes can be asked for.                                                               |

You cannot see the production Admin flags from the code, so the values above are the **code
defaults**. Production may differ.

## 3. What the user sees

1. They open the web app at `/sign-in` (or the sign-in screen in the phone app).
2. They type `aarav@fakecollege.edu.in` and press **Continue**.
3. A small Cloudflare check may run in the background. Usually it is invisible.
4. The screen changes to "Enter the code we sent to aarav@fakecollege.edu.in".
5. They open their email, see "**123456 is your Vouch code**", and type `123456`.
6. Because this email has no account yet, a new form appears. It asks for the birth date, graduation
   year, an optional invite code and a consent checkbox for the privacy notice. With
   `onboarding.v2` on it also asks for the first name and says "Verified as a student of FCE".
7. They press **Continue**. The account is created and they are signed in.
8. The app goes to `/`. Because the profile is still empty, it sends them to **onboarding**
   ([feature 08](08-onboarding.md)).

## 4. Sequence diagram

The first diagram shows asking for the code. The second shows checking it and creating the account.

```mermaid
sequenceDiagram
  autonumber
  actor S as Student
  participant W as Web app (SignInForm)
  participant A as API (identity)
  participant R as Redis
  participant T as Cloudflare Turnstile
  participant E as Resend (email)
  S->>W: types email, presses Continue
  W->>T: get a one-time captcha token
  T-->>W: token
  W->>A: POST /v1/auth/otp {email, turnstileToken}
  A->>R: rate limits (email, IP, device)
  A->>T: is this token real?
  T-->>A: yes
  A->>A: is the domain a listed college?
  A->>R: save hash of code (10 min)
  A->>E: send "123456 is your Vouch code"
  A-->>W: 200 {sent: true}
  W-->>S: "Enter the code"
```

```mermaid
sequenceDiagram
  autonumber
  actor S as Student
  participant W as Web app
  participant A as API (identity)
  participant R as Redis
  participant P as Postgres
  participant Q as Outbox relay + worker
  participant PR as profiles module
  S->>W: types 123456
  W->>A: POST /v1/auth/verify {email, code, device}
  A->>R: read code hash, compare
  A->>P: find user by email hash (none)
  A-->>W: 422 SIGNUP_DETAILS_REQUIRED (code kept)
  W-->>S: birth date, grad year, consent form
  S->>W: fills in, presses Continue
  W->>A: POST /v1/auth/verify {..., signup}
  A->>R: use up the code
  A->>P: one transaction: insert user, consent, device, session, outbox events
  A-->>W: 200 tokens + Set-Cookie vouch_refresh
  Q->>P: read outbox (user.created.v1)
  Q->>PR: onUserCreated
  PR->>P: insert empty profile
  W-->>S: go to onboarding
```

The HTTP status of each error code is in `packages/contracts/src/common/errors.js`
(`SIGNUP_DETAILS_REQUIRED` is 422). The client only looks at the error **code**, not the number.

## 5. Full code flow, step by step

### Part A: asking for the code

1. **`apps/web/src/pages/sign-in/SignInPage.jsx` → `SignInPage`**
   - In: nothing. The router (`SignInRoute` in `apps/web/src/app/App.jsx`) shows it only when
     you are signed out.
   - Does: draws the page and puts `SignInForm` in the card.
   - Next: `SignInForm`.
2. **`apps/web/src/features/auth/SignInForm.jsx` → `SignInForm`**, step `signedOut`
   - In: the email the student typed.
   - Does: checks the email shape on the device first with `isEmail` from `@vouch/domain`. If it is
     wrong, it shows `auth.email.invalid` and stops. No request is sent.
   - Out: calls `auth.requestCode(email.trim(), { idCard: false })` inside `run`, which sets
     `busy` (a spinner on the button) and catches errors.
   - Next: the shared auth flow.
3. **`packages/features-core/src/auth.js` → `createAuthFlow` → `requestCode`**
   - In: the email.
   - Does: gets a captcha token by calling `captchaToken()`, then calls the generated API
     function `requestOtp(client, { body: { email, turnstileToken } })`.
   - Out: on success it returns the new state `{ step: 'codeSent', email }`.
   - Next: `captchaToken`, then the API client.
4. **`apps/web/src/shared/lib/captcha.js` → `captchaToken`**
   - In: nothing.
   - Does: without a Turnstile site key (development) it returns `'dev'`. Otherwise it loads the
     Cloudflare Turnstile script, draws a hidden widget (`appearance: 'interaction-only'`) and
     waits for a token. If there is no token in time, it fails with "Turnstile timed out".
   - Out: a one-time token string.
5. **`packages/api-client/src/generated.js` → `requestOtp`**, then
   **`packages/api-client/src/client.js` → `createApiClient` → `call`**
   - In: the body above.
   - Does: sends `POST /v1/auth/otp` with the headers `x-app-version` and `Idempotency-Key` (a
     new random key, so a retried request does not send a second email).
   - Out: the JSON answer, or an `ApiError` with a `code`.
   - Web services are built once in `apps/web/src/app/services.js` → `createServices`.
6. **Server: `apps/api/src/platform/http.js` → `buildHttpServer`**
   - Does: security headers (helmet), CORS, the global Redis rate limit, the 64 KB body limit,
     and `auth.authenticate`. This route is `auth: 'public'`, so no token is needed.
   - Next: the route.
7. **`apps/api/src/modules/identity/adapters/http/routes.js` → `identityRoutes`**,
   `contractRoute(requestOtp, …)`
   - In: the request.
   - Does: `contractRoute` (in `apps/api/src/platform/routes.js`) checks the body against the
     zod schema `requestOtp` in `packages/contracts/src/http/identity.js`. The schema is strict:
     unknown fields are refused. Then the handler calls
     `handlers.requestOtp(request.body, contextOf(request))`. `contextOf` adds the client IP and
     the `Idempotency-Key`.
   - Next: the use case.
8. **`apps/api/src/platform/use-case.js` → `createUseCaseFactory`** (the wrapper)
   - Does: tracing, metrics, the access check (`authz: 'public'`), and idempotency
     (`idempotent: true`). The result is stored in Redis under `platform:idem:…` for 24 hours. The
     same key again returns the same answer without running the code twice.
9. **`apps/api/src/modules/identity/application/request-otp.js` → `makeRequestOtp`**
   (use case `identity.requestOtp`)
   1. `normaliseEmail` (`apps/api/src/modules/identity/domain/email.js`) trims, lowercases and
      removes a `+tag`. So `Aarav+dating@FakeCollege.edu.in` becomes
      `aarav@fakecollege.edu.in`. A bad address → `VALIDATION_FAILED`.
   2. `crypto.hmacEmail` (`apps/api/src/modules/identity/adapters/crypto/node-crypto.js`) makes
      the email HMAC. From here on the code uses this hash, not the address, as the key.
   3. `rateLimiter.hit` (`apps/api/src/platform/rate-limit.js`) counts in Redis:
      `identity:otp:email15m:{hash}` (3 per 15 min), `identity:otp:emailDay:{hash}` (10 per day),
      `identity:otp:ip:{ip}` (300 per hour) and, if a device id was sent,
      `identity:otp:device:{id}` (5 per hour). `failClosed: true` means "if Redis is down, refuse"
      → `TEMPORARILY_UNAVAILABLE`. Over a limit → `RATE_LIMITED`.
   4. `captcha.verify` (`apps/api/src/modules/identity/adapters/captcha/turnstile.js` →
      `createTurnstileVerifier`) posts the token to Cloudflare. A network error counts as "not
      verified". False → `CAPTCHA_FAILED`.
   5. `findCollegeForDomain` checks `colleges.all()` (rows of `platform.colleges`). The domain must
      match **exactly**: `alumni.fakecollege.edu.in` does not match. No college →
      `EMAIL_DOMAIN_NOT_ALLOWED`.
   6. `crypto.randomCode` makes a 6-digit code (leading zeros kept, `formatCode` in
      `apps/api/src/modules/identity/domain/otp.js`).
   7. `otpStore.save` (`apps/api/src/modules/identity/adapters/redis/otp-store.js` →
      `createOtpStore`) stores `identity:otp:{hash}` = `{ codeHash, attempts: 0 }` with a 10-minute
      TTL (`OTP_TTL_MS`). Only `crypto.hashCode(emailHmac, code)` is stored, never the code.
   8. `email.sendOtp` sends the code. With `EMAIL_PROVIDER=resend` it is
      `apps/api/src/modules/identity/adapters/email/resend.js` (subject
      "`123456 is your Vouch code`"). With `console` it is
      `apps/api/src/modules/identity/adapters/email/console.js` → `createConsoleEmailProvider`,
      which logs the code as `devOtp` and only the first 8 characters of the email hash.
   9. Steps 7 and 8 are wrapped in `orUnavailable` (`apps/api/src/modules/identity/application/errors.js`),
      which turns any Redis or email failure into `TEMPORARILY_UNAVAILABLE`.
   - Out: `{ sent: true }`.
10. **Back on the web:** `requestCode` returns `{ step: 'codeSent', email }`. `SignInForm` draws
    the code screen with `OtpInput` and a **Resend** button, which calls `requestCode` again.

### Part B: checking the code

11. **`SignInForm`**, step `codeSent`
    - Checks the code shape with `isOtp`. Then calls `auth.verify({ email, code, idCard: false })`.
12. **`packages/features-core/src/auth.js` → `verify`**
    - Builds the body: `email`, `code`, `device` (from `deviceInfo`: platform `web`, app version
      and the install id from `createInstallId`) and `tokenTransport: 'cookie'` on the web.
    - Calls the generated `verifyOtp(client, { body })` → `POST /v1/auth/verify`.
13. **`routes.js` → `contractRoute(verifyOtp, …)`**
    - Checks the body with the `verifyOtp` schema, then calls `handlers.verifyOtp`.
14. **`apps/api/src/modules/identity/application/verify-otp.js` → `makeVerifyOtp`**
    (use case `identity.verifyOtp`, `authz: 'public'`, **not** idempotent, because the answer
    holds tokens)
    1. `normaliseEmail` again. A bad email → `OTP_INVALID`.
    2. `rateLimiter.hit` on `identity:verify:ip:{ip}` (`RATE_LIMIT_VERIFY_IP_15M`, default 300 per
       15 min), fail closed.
    3. `otpStore.get` reads the stored hash. None → `OTP_EXPIRED` ("The code has expired. Request a
       new one.").
    4. `crypto.safeEqual` compares the hashes in constant time (so timing does not leak anything).
       If wrong: `otpStore.addFailedAttempt` counts it, and `judgeAttempt`
       (`domain/otp.js`) decides. The 5th wrong try (`OTP_MAX_ATTEMPTS`) deletes the code →
       `OTP_ATTEMPTS_EXHAUSTED`. Otherwise → `OTP_INVALID`.
    5. `read(stores => stores.users.findByEmailHmac(emailHmac))` looks for an account in
       `identity.users`.
    6. If it is not a banned account, `stores.bannedEmails.isBanned` checks
       `identity.banned_emails`. Banned → the code is used up → `ACCOUNT_BANNED`.
    7. **No account and no `signup` details** → `SIGNUP_DETAILS_REQUIRED`, with
       `details.collegeName` and `details.collegeShortName`. The code is **not** used up and the
       attempt is **not** counted, so the same code works on the next call.
15. **Back on the web:** `verify` catches `SIGNUP_DETAILS_REQUIRED` and returns
    `{ step: 'needsDetails', email, code, college }`. `SignInForm` shows the details form.

### Part C: creating the account

16. **`SignInForm`**, step `needsDetails`
    - Client checks: `isIsoDate` and `isAdult` (18+) → else `auth.signup.underage`; the privacy
      notice version from `GET /v1/config` must be one this build can show (`isShippedNotice`)
      → else `privacy.notice.unavailable`; the consent box must be ticked; with `onboarding.v2`
      the first name must be filled.
    - Calls `auth.verify` again with
      `signup: { birthDate, gradYear, consent: { noticeVersion, purposes: ['matching'] }, firstName?, inviteCode? }`.
17. **`verify-otp.js`** runs steps 1–6 again, then:
    1. `admit(domain, input)`: finds the college by domain. If `inviteOnly(college.id)` (the
       `beta.invite_only` flag for that college) is on: no code → `INVITE_CODE_REQUIRED`; the code
       is normalised with `normaliseInviteCode` (`domain/invite.js`), hashed with
       `crypto.hashToken`, and looked up with `stores.inviteCodes.findUsable`. Not usable →
       `INVITE_CODE_INVALID`. All of this happens **before** the email code is used up, so the
       student can fix a typo and try again.
    2. Graduation year: if `deps.graduation.requireAtSignup`, a missing year → "Add your
       graduation year."; a year in the past (`acceptableGradYear` in `domain/graduation.js`) →
       "Your graduation year must still be ahead."
    3. `otpStore.consume` deletes the code. If someone else used it a moment ago → `OTP_INVALID`.
    4. The notice version must equal `privacyNoticeVersion`. `isAdult` (`domain/age.js`) must be
       true, else `UNDERAGE`.
    5. `status` is `'active'` and `verification_method` is `'college_email'`.
    6. **One database transaction** (`uow.run`, built by `createUnitOfWork` in
       `apps/api/src/platform/uow.js`; see "unit of work" in the glossary). Inside it:
       - `stores.inviteCodes.redeem` counts one use of the invite (only for invite-only colleges).
       - `stores.users.insert` adds the row to `identity.users`, with `email_hmac`, a random
         `public_id` (`crypto.randomPublicId`), `birth_date`, `grad_year`, `college_id` and
         `email_enc` = `deps.pii.seal(address, 'identity.email:{userId}')` (encrypted, see
         [security](../05-security-and-privacy.md)).
       - `stores.consents.insert` adds a row to `identity.consents` (notice version and purposes).
       - `emit(userCreated, {...})` writes the event `user.created.v1` to `platform.outbox`, with
         the first name if one was given. Identity never stores the name.
       - `signIn` (`apps/api/src/modules/identity/application/sign-in.js`): adds a row to
         `identity.devices`, calls `startSession` (`application/sessions.js`), which adds a row to
         `identity.auth_sessions` with the **hash** of a new refresh token (valid 30 days,
         `REFRESH_TOKEN_TTL_MS`). `revokeOlderFamilies` ends older sign-ins beyond `SESSIONS_MAX`
         (default 1). It emits `user.signed_in.v1`. A brand-new account gets no login-alert email.
       - If anything fails, nothing is saved (the whole transaction is rolled back).
    7. `tokenPair` (`application/sessions.js`) asks the token issuer for an **access token** (a
       signed JWT valid 15 minutes, `ACCESS_TOKEN_TTL_MS`) and returns both tokens.
    - Out: `{ tokens, user: { userId: publicId, status: 'active', newUser: true } }`.
18. **`routes.js` → `deliverTokens`**
    - With `tokenTransport: 'cookie'` (web) it puts the refresh token in the `vouch_refresh`
      cookie (httpOnly, Secure, SameSite=Strict, path `/v1/auth/refresh`) and removes it from the
      body. JavaScript in the page can never read it. The phone app uses `'body'` and keeps it in
      secure storage.
19. **`packages/api-client/src/index.js` → `createSession` → `accept`**
    - Keeps the access token **in memory only** and tells listeners "signed in".
    - `apps/web/src/app/services.js`: `session.subscribe` starts the real-time socket
      (`realtime.start()`, see [chat](16-chat.md)).
20. **`verify`** returns `{ step: 'signedIn' }`. `SignInRoute` now sees `signedIn` and
    navigates to `/`.
21. **`apps/web/src/app/App.jsx` → `RequireSession` and `RequireOnboarded`**
    - `useOnboarding` finds the profile is not finished and redirects to `/onboarding`. With
      `onboarding.v2` on, the app shell opens instead and onboarding continues from inside it.

### Part D: in the background

22. **`apps/api/src/platform/events/relay.js` → `createRelay`** picks up `user.created.v1` from
    `platform.outbox` (it is woken by `LISTEN platform_outbox`) and adds a BullMQ job to the
    `evt.profiles` queue. See [how events work](../01-system-overview.md).
23. **`apps/api/src/modules/profiles/application/events.js` → `onUserCreated`** (wired in
    `apps/api/src/modules/profiles/manifest.js`)
    - Checks the first name with `checkProfileText`. A name with a link or phone number is
      dropped, and onboarding asks for it again.
    - `createEmptyProfile` → `stores.profiles.insertIfMissing` adds one row to
      `profiles.profiles`. "If missing" means a second delivery of the same event does nothing.
24. `user.signed_in.v1` is consumed by the notifications module (see
    [sign-in and sessions](04-sign-in-and-sessions.md)).

## 6. Data flow with fake examples

Request 1, ask for a code:

```http
POST /v1/auth/otp
x-app-version: 1.0.0
Idempotency-Key: 7d1c0c2e-0000-4000-8000-000000000001

{ "email": "aarav@fakecollege.edu.in", "turnstileToken": "fake-token" }
```

```json
{ "sent": true }
```

Request 2, the code without details:

```json
{
  "email": "aarav@fakecollege.edu.in",
  "code": "123456",
  "device": { "platform": "web", "appVersion": "1.0.0", "installId": "0b8f...fake" },
  "tokenTransport": "cookie"
}
```

```json
{
  "error": {
    "code": "SIGNUP_DETAILS_REQUIRED",
    "message": "…",
    "details": { "collegeName": "Fake College of Engineering", "collegeShortName": "FCE" },
    "requestId": "req-fake-1"
  }
}
```

Every error has this shape (`error.code`, `error.message`, optional `error.details`,
`error.requestId`). It is built in `apps/api/src/platform/errors.js`.

Request 3, with details:

```json
{
  "email": "aarav@fakecollege.edu.in",
  "code": "123456",
  "device": { "platform": "web", "appVersion": "1.0.0" },
  "tokenTransport": "cookie",
  "signup": {
    "birthDate": "2005-04-12",
    "gradYear": 2027,
    "consent": { "noticeVersion": "2026-12-draft-5", "purposes": ["matching"] }
  }
}
```

```json
{
  "tokens": {
    "accessToken": "eyJ...fake",
    "accessTokenExpiresAt": "2026-12-30T10:15:00.000Z",
    "refreshTokenExpiresAt": "2027-01-29T10:00:00.000Z"
  },
  "user": { "userId": "u_fakePublicId", "status": "active", "newUser": true }
}
```

Plus the header `Set-Cookie: vouch_refresh=...; HttpOnly; Secure; SameSite=Strict; Path=/v1/auth/refresh`.

Where the data goes:

| Data                  | Where it goes                                          | Form                                       |
| --------------------- | ------------------------------------------------------ | ------------------------------------------ |
| Email address         | Resend (to send the email); `identity.users.email_enc` | Plain to Resend; encrypted in the database |
| Email address         | `identity.users.email_hmac`, Redis keys                | HMAC (a keyed fingerprint)                 |
| Code                  | The student's inbox; Redis                             | Plain in the email; only a hash in Redis   |
| Birth date, grad year | `identity.users`                                       | Plain                                      |
| First name            | `user.created.v1` event → `profiles.profiles.name`     | Plain                                      |
| Refresh token         | Cookie; `identity.auth_sessions.token_hash`            | Plain in the cookie; hash in the database  |
| Access token          | Browser memory                                         | Signed JWT                                 |

## 7. Tables and Redis keys

| Store    | Name                                                              | Read or write                             |
| -------- | ----------------------------------------------------------------- | ----------------------------------------- |
| Postgres | `platform.colleges`                                               | read (domain list)                        |
| Postgres | `identity.users`                                                  | read, write                               |
| Postgres | `identity.banned_emails`                                          | read                                      |
| Postgres | `identity.invite_codes`                                           | read, write (only invite-only colleges)   |
| Postgres | `identity.consents`, `identity.devices`, `identity.auth_sessions` | write                                     |
| Postgres | `platform.outbox`, `platform.inbox`                               | write (events)                            |
| Postgres | `profiles.profiles`                                               | write (by the profiles consumer)          |
| Redis    | `identity:otp:{emailHmac}`                                        | the code hash, 10 min                     |
| Redis    | `platform:rl:identity:otp:*`, `platform:rl:identity:verify:ip:*`  | rate limits                               |
| Redis    | `platform:idem:…`                                                 | idempotency for `POST /v1/auth/otp`, 24 h |
| Redis    | `bull:evt.profiles:*`                                             | the background job                        |

## 8. External services

| Service              | Why                          | If it is down                                                                       |
| -------------------- | ---------------------------- | ----------------------------------------------------------------------------------- |
| Cloudflare Turnstile | Stops bots asking for codes. | The check returns false → `CAPTCHA_FAILED`. Nobody can ask for a code.              |
| Resend               | Sends the code email.        | `TEMPORARILY_UNAVAILABLE`. The code is saved but not sent; the student tries again. |

See [technologies and services](../02-tech-and-services.md).

## 9. Security checks and limits

- **No account guessing.** `POST /v1/auth/otp` says `{ sent: true }` for any allowed email,
  whether or not an account exists. Only the person who has the code learns more.
- **Exact domain match.** Subdomains like `alumni.` or look-alike domains are refused.
- **One mailbox, one account.** The `+tag` is removed before hashing.
- **Rate limits** on emails, IP and device, failing closed.
- **5 wrong codes** delete the code. A code lives 10 minutes.
- **The code is never stored**, only its hash; the comparison is constant-time.
- **18+ only**, checked on the device and again on the server.
- **Consent** to the current notice version is recorded with the account.
- **Banned emails** cannot sign up again, even after the old account was deleted.
- **Tokens**: the refresh token is in an httpOnly cookie on the web; only its hash is in the
  database. The access token lives in memory for 15 minutes.
- **No personal data in logs**: the test "logs contain no email address, OTP code or token"
  checks this (see section 11).

## 10. What can go wrong

| Problem                            | Error code                                    | What the student sees (i18n key in `packages/features-core/src/auth.js` → `ERROR_KEYS`)                                                  |
| ---------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Email is not from a listed college | `EMAIL_DOMAIN_NOT_ALLOWED`                    | `auth.email.notAllowed`                                                                                                                  |
| Bad email shape                    | `VALIDATION_FAILED`                           | `auth.email.invalid`                                                                                                                     |
| Captcha failed                     | `CAPTCHA_FAILED`                              | `auth.face.captcha`                                                                                                                      |
| Too many codes asked               | `RATE_LIMITED`                                | `auth.rateLimited`                                                                                                                       |
| Redis or email down                | `TEMPORARILY_UNAVAILABLE`                     | `auth.face.tryLater`                                                                                                                     |
| Wrong code                         | `OTP_INVALID`                                 | `auth.code.invalid`                                                                                                                      |
| Code expired, or 5 wrong tries     | `OTP_EXPIRED`, `OTP_ATTEMPTS_EXHAUSTED`       | `auth.code.expired`                                                                                                                      |
| Under 18                           | `UNDERAGE`                                    | `auth.signup.underage`                                                                                                                   |
| Invite needed or wrong             | `INVITE_CODE_REQUIRED`, `INVITE_CODE_INVALID` | `auth.signup.invite.required`, `auth.signup.invite.invalid`                                                                              |
| Email is banned                    | `ACCOUNT_BANNED`                              | `auth.banned` (an existing banned account gets an appeal token and goes to `/appeal`, see [feature 28](28-bans-restrictions-appeals.md)) |
| Account is being deleted           | `FORBIDDEN`                                   | `common.error`                                                                                                                           |
| No internet                        | `NETWORK`                                     | `common.offline`                                                                                                                         |
| Anything else                      | —                                             | `common.error`                                                                                                                           |

## 11. Tests that cover it

- `apps/api/test/modules/identity/domain.test.js`: `normaliseEmail`, `findCollegeForDomain`
  (exact match only), age, OTP rules.
- `apps/api/test/modules/identity/use-cases.test.js`: `describe('requestOtp')` (always
  `{ sent: true }`, fails closed, captcha and domain), `describe('verifyOtp')` (happy path, wrong
  code, expired code, under 18, banned, deleted), `describe('invite-only colleges (Phase 15)')`.
- `apps/api/test/modules/identity/identity.integration.test.js` (real Postgres and Redis): "full
  cycle: OTP → SIGNUP_DETAILS_REQUIRED (code kept) → sign-up → refresh …", "rate limits trigger at
  their thresholds", "OTP requests fail closed when Redis is down", "logs contain no email address,
  OTP code or token", "rejects alumni.<college domain> …".
- `apps/web/e2e/sign-in.spec.js`: "a new student signs in with the emailed code and lands in
  onboarding", "a wrong code is refused with a readable message".

## 12. Summary

1. The student enters a college email; `request-otp.js` checks limits, the captcha and the domain.
2. A 6-digit code is emailed (Resend); only its hash sits in Redis for 10 minutes.
3. `verify-otp.js` checks the code; a new email gets `SIGNUP_DETAILS_REQUIRED` and the code is kept.
4. With birth date, graduation year and consent, one transaction creates the user, consent,
   device, session and the `user.created.v1` event.
5. The browser gets a memory-only access token and an httpOnly refresh cookie; the profiles
   module creates an empty profile and the student goes to onboarding.
