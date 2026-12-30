# Feature 02 · Sign-up with a face check (no college email)

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Some students have no college email. This route lets them join with **any** email. Optionally they
first verify a phone number by SMS. They then upload a clear "reference" photo of their face and do a
live face check in the camera. If the live face matches the photo, looks adult and is not a
duplicate of another account, the account turns on by itself. If not, a moderator decides.

## 2. Status and flag

**Status: Built but switched off** (by code default).

New face sign-ups are open only when **all** these checks in `createFaceSignupAvailability`
(`apps/api/src/platform/face-signup.js`) pass. A flag on the Admin Flags page alone is not enough.

| Check                                                                                         | Code default                 | Block code (shown to staff only) |
| --------------------------------------------------------------------------------------------- | ---------------------------- | -------------------------------- |
| Flag `auth.face_signup.v1` on (env default `FACE_SIGNUP_ENABLED`)                             | **off**                      | `flag_off`                       |
| `FACE_PROVIDER` is not `off`                                                                  | `dev`                        | `face_off`                       |
| `SMS_PROVIDER` is not `off`, only while `FACE_SIGNUP_PHONE_REQUIRED=true`                     | `dev`; phone required `true` | `sms_off`                        |
| `APP_MIN_SUPPORTED_VERSION` ≥ `FACE_SIGNUP_MIN_APP_VERSION`                                   | —                            | `app_version`                    |
| `PRIVACY_NOTICE_VERSION` describes the face route and has no placeholders (`faceNoticeReady`) | —                            | `privacy_notice`                 |
| In production, `R2_PRIVATE_BUCKET` is set                                                     | —                            | `private_bucket`                 |

`render.free.yaml` sets `FACE_SIGNUP_PHONE_REQUIRED=false` and `SMS_PROVIDER=off`, so the free plan
uses the route **without** a phone. Whether production has the flag on is not visible from the code.

Accounts that already signed up this way keep signing in even when the route is closed.

Other limits (env, code defaults): `FACE_CHECK_ATTEMPTS_PER_DAY` 3, `FACE_SESSIONS_PER_DAY` 10,
`FACE_DAILY_CAP` 200 (whole service per UTC day), `LIVENESS_MIN_CONFIDENCE` 90,
`FACE_MATCH_SIMILARITY` 95, `FACE_DUPLICATE_SIMILARITY` 90, `FACE_SIGNUP_MIN_AGE_LOW` 18,
`RATE_LIMIT_FACE_SIGNUP_DEVICE_DAY` 3, `RATE_LIMIT_FACE_SIGNUP_IP_DAY` 20.

## 3. What the user sees

1. On `/sign-in` they press **"Sign up with a face check"** (shown only when `GET /v1/config` says
   `auth.face_signup.v1` is true).
2. They read the privacy notice and agree.
3. **With the phone step:** they type an Indian mobile number, get an SMS code and type it.
   **Without it** (free plan): this step is skipped.
4. They type any email, get the 6-digit email code and type it (same as
   [feature 01](01-sign-up-college-email.md)).
5. They fill in details: birth date, their college (chosen from a list, only "claimed"), consent
   and a separate **biometric consent** box.
6. The account is created as **pending review**. The app goes to `/verify`.
7. On `/verify` they upload a reference photo, then press **Start** for the live check. The AWS
   camera screen shows an oval and flashing colours.
8. Result:
   - **Passed** → "Activating…", then the app opens. Soon after, onboarding.
   - **Held for a person** → "We're checking your account".
   - **Failed** → "Try again" with the number of tries left today.
9. On a computer without a camera they can press "Use my phone" to get a one-time link
   (`/verify/face`).

## 4. Sequence diagrams

Part 1: creating the account (shown here without the phone step).

```mermaid
sequenceDiagram
  autonumber
  actor S as Student
  participant W as Web (FaceSignup)
  participant A as API identity
  participant R as Redis
  participant P as Postgres
  S->>W: Sign up with a face check
  W->>W: startFaceWithoutPhone (device id only)
  S->>W: any email
  W->>A: POST /v1/auth/otp {verification: face, deviceId}
  A->>A: faceSignup availability check
  A->>R: save code hash
  A-->>W: {sent: true}
  S->>W: code, details, biometric consent
  W->>A: POST /v1/auth/verify {verification: face, signup{collegeId, biometricConsent, signupDeviceId}}
  A->>R: per-device and per-IP limit (3 and 20 a day)
  A->>P: insert user (pending_review, method face), consent incl. biometric
  A-->>W: tokens (pendingReview in the token)
  W-->>S: go to /verify
```

Part 2: the reference photo and the live check.

```mermaid
sequenceDiagram
  autonumber
  participant W as Web (VerifyPage)
  participant A as API safety (path2)
  participant M as media
  participant B as Private bucket
  participant K as AWS Rekognition
  participant Q as Worker (events)
  W->>A: POST /v1/verification/reference-photo/uploads
  A-->>W: uploadId (Redis safety:vimg, 1 h)
  W->>A: PUT /v1/verification/uploads/{uploadId} (JPEG bytes)
  A->>M: prepareVerificationImage (check, re-encode)
  A->>B: write sealed (encrypted) image
  W->>A: POST /v1/verification/reference-photo {uploadId}
  W->>A: POST /v1/verification/face-check
  A->>A: daily cap (Redis safety:face:cap)
  A->>K: CreateFaceLivenessSession
  A-->>W: sessionId + short-lived credentials
  W->>K: camera stream (Amplify FaceLivenessDetectorCore)
  W->>A: POST /v1/verification/face-check/{id}/result
  A->>K: GetFaceLivenessSessionResults, CompareFaces, DetectFaces, SearchFacesByImage
  A->>B: sealed best frame
  A-->>W: {status: passed}
  A->>K: IndexFaces (save face template)
  A->>Q: verification.face_passed.v1
  Q->>Q: identity sets status active, profiles re-checks main photo
```

## 5. Full code flow

### Part A: the email and account (shared with feature 01)

1. **`apps/web/src/features/auth/SignInForm.jsx` → `SignInForm`**
   - `faceOffered` is `flags['auth.face_signup.v1'] === true` (from `useFlags`). The button sets
     `faceSignup` to true, which lazily loads `FaceSignup` (its own code chunk).
2. **`apps/web/src/features/auth/FaceSignup.jsx` → `FaceSignup`**
   - Reads `config.faceSignup.phoneRequired`. After the notice, without a phone step it calls
     `auth.startFaceWithoutPhone()`; with it, `auth.requestPhoneCode(e164)` and then
     `auth.verifyPhoneCode(e164, code)`.
3. **`packages/features-core/src/auth.js` → `createAuthFlow`**
   - `startFaceWithoutPhone` returns `{ step: 'faceEmail', face: { ticket: null, deviceId } }`. The
     device id is the install id (`createInstallId`).
   - `requestPhoneCode` → `POST /v1/auth/signup/phone/otp` with a Turnstile token and the device id.
   - `verifyPhoneCode` → `POST /v1/auth/signup/phone/verify`; keeps the returned **sign-up ticket in
     memory only**.
4. **Phone step on the server:
   `apps/api/src/modules/identity/application/signup-phone.js` → `makeSignupPhone`**
   - `assertAvailable`: refuses with `FEATURE_DISABLED` unless the route is open **and** the phone
     step is required.
   - `requestSignupPhoneOtp`: `normaliseIndianMobile` → `crypto.hmacPhone` → rate limits
     `identity:sms:phoneHour/phoneDay`, `identity:signup:ip`, `identity:signup:device` (fail closed)
     → Turnstile → `smsBudget.take()` (the daily SMS cap, `application/sms-budget.js`) → code saved in
     Redis under a key made from the phone hash and device hash → `sms.sendOtp` (MSG91,
     `apps/api/src/modules/identity/adapters/sms/msg91.js`). Answer `{ sent: true }` always.
   - `verifySignupPhone`: checks the code like an email code. **Only after a correct code** it says
     `ACCOUNT_BANNED` (banned number) or `PHONE_IN_USE`. Then it makes a random ticket, stores only
     its SHA-256 in Redis (`identity:signup:{sha256}`, `SIGNUP_TICKET_TTL_MINUTES`, default 30) with
     the number **sealed** (`pii.seal(e164, ticketAad(hash))`) and the device hash. Returns the
     ticket and a masked number such as `+91 ••••• •3210`.
5. **`requestCode(email, { face })`** → `POST /v1/auth/otp` with `verification: 'face'` and
   `deviceId`.
   - **`apps/api/src/modules/identity/application/request-otp.js` → `makeRequestOtp`**: for a
     non-college email it calls `faceSignup({})`. If the route is closed, only an **existing**
     account gets a code, but every caller still sees `{ sent: true }`.
6. **`verify({ email, code, face, signup })`** → `POST /v1/auth/verify` with
   `verification: 'face'`, `signup.collegeId`, `signup.biometricConsent: true`,
   `signup.signupDeviceId` and, if there was a phone step, `signup.signupTicket`.
7. **`apps/api/src/modules/identity/application/verify-otp.js` → `makeVerifyOtp`** (face parts)
   - `admit`: `viaFace` is true only when the domain is **not** a college domain (a college email
     always follows feature 01). Calls `deps.faceSignup({})`; closed → `FEATURE_DISABLED`. The
     college comes from `signup.collegeId`; missing → "Choose your college."
   - Biometric consent missing → "Agree to the live face check to continue."
   - `faceTicketFor`: with the phone step, `ticketFor` reads the ticket without using it
     (`tickets.peek`), checks the device hash, the ban list and that the number is still free.
     Without the phone step, a device id is required ("Update the app to continue.").
   - Notice version and `isAdult`, then, with no ticket, the rate limits
     `identity:facesignup:device:{hash}` (3 a day) and `identity:facesignup:ip:{ip}` (20 a day),
     fail closed.
   - The email code is used up. The ticket is claimed (`tickets.claim`), once.
   - In one transaction: `users.insert` with `status: 'pending_review'` and
     `verificationMethod: 'face'`; with a ticket, `users.setPhone` moves the number onto the account
     (re-sealed for this user); `consents.insert` adds the purpose `biometric`; `user.created.v1`;
     `signIn`. If the transaction fails, the ticket is put back (`tickets.restore`).
   - `tokenPair` marks the access token `pendingReview: true`. The platform then allows only the
     routes a pending account may use (`PENDING_REVIEW_ROUTES` in `apps/api/src/platform/routes.js`).
8. **`apps/web/src/app/App.jsx` → `RequireOnboarded`**: the onboarding call answers
   `ACCOUNT_PENDING_REVIEW`, so the app goes to `/verify`.

### Part B: the verify screen

9. **`apps/web/src/pages/verify/VerifyPage.jsx` → `VerifyPage`** uses
   **`packages/features-core/src/verification/index.js` → `useVerification`**.
   - `getVerificationStatus` (`GET /v1/verification/status`) is polled (`pollInterval`).
     `nextVerificationStep` and `faceSignupSteps` decide which step to show.
10. **Reference photo** (`useVerification` → the `reference` mutation):
    1. `createReferencePhotoUpload` → `POST /v1/verification/reference-photo/uploads`.
       **`apps/api/src/modules/safety/application/path2.js` → `makePath2` →
       `createReferencePhotoUpload`**: checks biometric consent, the phone step (if required), file
       size (`UPLOAD_MAX_BYTES`) and type, then `imageSlot` stores `safety:vimg:{uploadId}` in Redis
       for 1 hour with the user id, the target key `verification/ref/{id}.jpg.enc` and the AAD.
    2. `sendVerificationImage` → `PUT /v1/verification/uploads/{uploadId}` with the JPEG bytes
       (route in `apps/api/src/modules/safety/adapters/http/routes.js`).
       **`storeVerificationImage`**: `media.prepareVerificationImage` checks the real type and
       re-encodes it (upright, no metadata, at most 2048 px); `pii.seal` encrypts it in memory; the
       plain bytes are overwritten with zeros; `media.privateObjects.write` writes only the sealed copy
       to the **private** bucket. A storage failure → `STORAGE_UNAVAILABLE`.
    3. `submitReferencePhoto` → `POST /v1/verification/reference-photo`. **`submitReferencePhoto`**
       checks the image was really stored (`storedImageKey`), saves the key in
       `safety.reference_photos` (`stores.path2.setReferencePhoto`) and deletes the older photo.
11. **Start the live check:** `startFaceCheck` → `POST /v1/verification/face-check`.
    **`start(userId, false)`**:
    - Needs biometric consent, the phone step (if required) and a reference photo.
    - A face sign-up already waiting for a moderator → `CONFLICT` "We're checking your account."
    - `attemptsLeft`: 0 → `FACE_CHECK_LIMIT`.
    - `takeFaceBudget`: Redis `safety:face:cap:{YYYY-MM-DD}` (seeded from Postgres if missing,
      2-day TTL). Over `FACE_DAILY_CAP` → `FACE_CHECKS_PAUSED`, and the gauge
      `vouch_face_cap_reached` becomes 1 (an alert). Redis down → `TEMPORARILY_UNAVAILABLE`.
    - `face.createLivenessSession()` (`apps/api/src/modules/safety/adapters/face/rekognition.js`,
      AWS `CreateFaceLivenessSession`). If it fails the count is given back.
    - Inserts a row in `safety.face_checks` (`status: 'started'`).
    - Returns `sessionId` and `face.clientCredentials()`: 15-minute AWS credentials (STS AssumeRole)
      that may only stream this check.
12. **`apps/web/src/features/face-check/FaceCheck.jsx` → `FaceCheck`** shows
    **`apps/web/src/features/face-check/FaceLiveness.jsx`** (`FaceLivenessDetectorCore` from
    `@aws-amplify/ui-react-liveness`). The camera video goes **straight to AWS**, not to Vouch.
13. **Finish:** `completeFaceCheck` → `POST /v1/verification/face-check/{id}/result`.
    **`complete(userId, faceCheckId)`**:
    1. A check already decided returns the stored result (it is read only once).
    2. Opens the sealed reference photo with `open`, which also writes a row to
       `platform.pii_access_log` (purpose `face_match`).
    3. `face.getLivenessResult`: not `SUCCEEDED` → `expired`; confidence below 90 → `liveness`.
    4. `face.compareFaces(reference, frame)`: similarity below 95 → `no_match`.
    5. `face.detectAge(frame)`: the whole estimated age range must be adult. A range touching under
       18 → held for a person (`under_age`). No estimate → first time a provider error (try again,
       no attempt used); a second time the same day → held (`age_unavailable`).
    6. `face.searchFace(frame, 90)`: other accounts with the same face. Any hit → held
       (`duplicate`, or `banned_face` if that account is banned).
    7. The best frame is sealed and written to `verification/frames/{faceCheckId}/{id}.enc`
       (`stores.path2.reserveFrame` first, so a crash never loses track of it).
    8. In one transaction `completeFaceCheck` saves the result. **Auto approved** →
       `markTemplatePending`. **Held** → a row in `safety.verification_reviews` (`path: 'face'`)
       for the queue in [feature 35](35-admin-verification-queues.md).
    9. For an auto approval, `saveTemplate` runs at once.
14. **`saveTemplate(faceCheckId)`**: opens the frame, takes a lock, searches again (to catch a
    duplicate saved in the meantime), then `face.indexFace` (AWS `IndexFaces`) and
    `stores.path2.insertTemplate` (`safety.face_templates`). It emits
    **`verification.face_passed.v1`** and deletes the frame. On error it retries with backoff (up to
    6 times, first after 1 minute); the job `safety.faceTemplateTick` runs **every minute**
    (`templateTick`, which also closes checks left open for 30 minutes with `abandonTick`).
15. **Events** (through the outbox, see [system overview](../01-system-overview.md)):
    - Identity: `makeOnFacePassed` (`apps/api/src/modules/identity/application/ban.js`) sets the
      account from `pending_review` to `active`, only if it is still a pending face account.
    - Profiles: `onFacePassed` (`apps/api/src/modules/profiles/application/events.js`) queues a
      re-check of the main photo (a face account's main photo must match its face).
16. **Back on the web:** the status poll sees the account active; `enterApp` refreshes the token so
    it no longer says "pending review", and the app goes to onboarding
    ([feature 08](08-onboarding.md)).

### Part C: the phone link (no camera on the computer)

17. `createFaceCheckWebLink` → `POST /v1/verification/face-check/web-link` makes a single-use link
    (hash stored in `safety.face_links`, lifetime `FACE_WEB_FALLBACK_TTL_MINUTES`, default 15).
18. On the phone, `/verify/face` (`apps/web/src/pages/verify/FaceLinkPage.jsx`, hook
    `useFaceCheckLink`) calls `startFaceCheckFromLink` and `completeFaceCheckFromLink`. These are
    public routes: the link token is the proof. They are limited by `safety:facelink:ip:{ip}`
    (30 an hour) and a claim key `safety:facelink:claim:{hash}` (10 minutes) so a link is used once.

## 6. Data flow with fake examples

`POST /v1/auth/verify` (face, no phone step):

```json
{
  "email": "aarav.personal@example.com",
  "code": "123456",
  "device": { "platform": "web", "appVersion": "1.2.0", "installId": "0b8f…fake" },
  "tokenTransport": "cookie",
  "verification": "face",
  "signup": {
    "birthDate": "2005-04-12",
    "collegeId": "00000000-0000-4000-8000-00000000c011",
    "biometricConsent": true,
    "signupDeviceId": "0b8f…fake",
    "consent": { "noticeVersion": "2026-12-draft-5", "purposes": ["matching"] }
  }
}
```

Answer:

```json
{
  "tokens": {
    "accessToken": "eyJ…fake",
    "accessTokenExpiresAt": "…",
    "refreshTokenExpiresAt": "…"
  },
  "user": { "userId": "u_fakePublicId", "status": "pending_review", "newUser": true }
}
```

Answer of `POST /v1/verification/face-check`:

```json
{
  "faceCheckId": "…",
  "sessionId": "…",
  "provider": "rekognition",
  "credentials": {
    "region": "ap-south-1",
    "accessKeyId": "ASIA…fake",
    "secretAccessKey": "…",
    "sessionToken": "…",
    "expiration": "…"
  }
}
```

Answer of `POST /v1/verification/face-check/{id}/result`:

```json
{ "status": "passed", "attemptsLeftToday": 2 }
```

| Data                   | Goes to                                                           | Form                                                   |
| ---------------------- | ----------------------------------------------------------------- | ------------------------------------------------------ |
| Phone number (if used) | MSG91 (SMS), Redis ticket, `identity.users.phone_enc`             | Plain to MSG91; sealed elsewhere; HMAC in `phone_hmac` |
| Reference photo        | Private bucket `verification/ref/…`                               | Sealed (AES-256-GCM)                                   |
| Camera video           | AWS Rekognition directly                                          | Not stored by Vouch                                    |
| Best frame             | Private bucket `verification/frames/…`, then deleted              | Sealed                                                 |
| Face template          | AWS face collection (`IndexFaces`), id in `safety.face_templates` | AWS face vector, not an image                          |

## 7. Tables and Redis keys

- Postgres: `identity.users`, `identity.consents`, `identity.devices`, `identity.auth_sessions`,
  `safety.reference_photos`, `safety.face_checks`, `safety.face_templates`, `safety.face_links`,
  `safety.verification_reviews`, `safety.bans` (read), `platform.pii_access_log`, `platform.outbox`.
- Redis: `identity:otp:*`, `identity:signup:{sha256}`, `platform:rl:identity:facesignup:*`,
  `platform:rl:identity:sms:*`, `safety:vimg:{uploadId}` (1 h), `safety:face:cap:{day}` (2 days),
  `safety:facelink:claim:*` (10 min), `platform:rl:safety:facelink:ip:*`.

## 8. External services

| Service                                                 | Use                                 | If it is down                                                               |
| ------------------------------------------------------- | ----------------------------------- | --------------------------------------------------------------------------- |
| AWS Rekognition (liveness, compare, age, search, index) | The face check                      | Provider error → "try again", no attempt used; templates retry every minute |
| AWS STS                                                 | Short-lived camera credentials      | The check cannot start                                                      |
| MSG91                                                   | SMS code (only with the phone step) | `TEMPORARILY_UNAVAILABLE`                                                   |
| Turnstile, Resend                                       | As in feature 01                    | As in feature 01                                                            |
| S3-compatible storage (private bucket)                  | Sealed images                       | `STORAGE_UNAVAILABLE`                                                       |

## 9. Security checks and limits

- The whole route is behind one combined check; a stored flag cannot bypass it.
- A college email can never use this route (it always follows feature 01).
- Separate, explicit biometric consent is required and recorded as a purpose.
- The account is `pending_review` until a pass; a pending token can use only a few routes.
- Phone and email answers never reveal whether an account exists; ban and "number in use" are told
  only after a correct code.
- Per-device and per-IP limits, a daily attempts limit per person, and a service-wide daily cap,
  all failing closed.
- Images are sealed with an AAD tied to the owner and purpose, stored only in a private bucket, and
  each decryption is logged.
- Duplicate faces, banned faces and possible minors are **never refused or approved automatically**;
  a person decides.
- A college chosen on this route is only "claimed"; the account is not "student verified" until an
  ID card is checked ([feature 03](03-id-card-verification.md)).

## 10. What can go wrong

| Problem                                 | Code                                                           | User sees                                                  |
| --------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------- |
| Route closed                            | `FEATURE_DISABLED`                                             | `auth.face.unavailable`                                    |
| Ticket expired or reused                | `SIGNUP_TICKET_INVALID`                                        | `auth.face.ticketInvalid`                                  |
| Number already used                     | `PHONE_IN_USE`                                                 | `auth.face.phoneInUse`                                     |
| Too many sign-ups from this device      | `RATE_LIMITED`                                                 | `auth.rateLimited`                                         |
| No tries left today                     | `FACE_CHECK_LIMIT`                                             | `face.error.limit`                                         |
| Daily service cap reached               | `FACE_CHECKS_PAUSED`                                           | `face.error.paused`                                        |
| Photo too big / wrong type / unreadable | `FILE_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE`, `IMAGE_UNREADABLE` | `upload.error.*`                                           |
| Storage down                            | `STORAGE_UNAVAILABLE`                                          | `upload.error.storage`                                     |
| Liveness, match or expiry failure       | result `failed`                                                | "Try again", tries left                                    |
| Duplicate, banned face, age unclear     | held                                                           | "We're checking your account"                              |
| No camera                               | —                                                              | `cameraHelpKey` gives help text; the phone link is offered |

## 11. Tests that cover it

- `apps/api/test/modules/phase30/signup.integration.test.js`, `face.integration.test.js`,
  `face-template.integration.test.js`, `sms-cap.integration.test.js`.
- `apps/api/test/modules/phase31/face-no-phone.integration.test.js` (for example "limits face
  sign-ups without a phone to 3 a device a day (fails closed)", "an estimated minor is held for age
  review").
- `apps/api/test/modules/phase32/face-cap.integration.test.js`, `face-restart.integration.test.js`,
  `face-attacker.integration.test.js`.
- `apps/web/e2e/face-signup.spec.js`.

## 12. Summary

1. A student without a college email signs up with any email (and maybe a phone) after one
   combined "is it open?" check.
2. The account starts `pending_review` with a separate biometric consent.
3. A sealed reference photo is uploaded; the camera check streams straight to AWS.
4. The server reads the result, compares faces, estimates age and looks for duplicates.
5. A clean pass saves a face template and `verification.face_passed.v1` activates the account;
   anything unclear goes to a moderator.
