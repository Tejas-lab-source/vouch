# Phase 15A — Trust & Verification: Start Plan

**Status of prerequisites:**

- Phases 1–14 are approved ✅ (`docs/phases/PHASE-01.md` … `PHASE-14.md`).
- The design update is approved ✅ (`docs/design/DESIGN-UPDATE.md`).
- Phase 15 is paused, waiting for the owner's accounts (`docs/phases/PHASE-15.md`).
- **PR #11 was still open at the 2026-11-28 check** (clean, fast-forward). This plan starts
  from its head (`df321c5`), which is exactly what `main` becomes when it is merged. Stage 1
  starts only once `main` contains it.

**Baseline:** the status audit of 2026-11-28. Everything below reuses what exists:

- the ID-card flow and the `pr` (pending-review) token gate
- consents
- reports, the evidence pipeline, bans and retention jobs
- ports, pipelines and the outbox

**Module ownership:**

| Module    | Owns                                                                          |
| --------- | ----------------------------------------------------------------------------- |
| identity  | Accounts, sessions, email and phone                                           |
| safety    | Verification, ID and face data, reports, appeals, lawful requests, grievances |
| profiles  | Cards and discovery preferences                                               |
| discovery | Filters                                                                       |
| chat      | Messages                                                                      |

Outside research below cites its sources. Prices from third parties are marked
**unverified** and must be confirmed in the provider's console or quote before relying on them.

---

## 1. Recommendation: liveness, face match and face search

### What we need

| Need                                                    | Where it runs                                         |
| ------------------------------------------------------- | ----------------------------------------------------- |
| Active liveness                                         | Expo / React Native (iOS and Android) **and** the web |
| 1:1 match: live face vs the reference photo             | Server                                                |
| 1:N search for one face = one account, and banned faces | Server                                                |
| Region                                                  | India if possible                                     |
| Biometric data kept                                     | Only a provider-held template; deletable              |

### Comparison

|                                | **AWS Rekognition Face Liveness + CompareFaces + Collections**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | **HyperVerge**                                                                                                                                                                                  | **Cashfree Secure ID**                                                                                                                                                                                                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Liveness SDKs                  | Official: **React (web), Swift (iOS), Android** via Amplify `FaceLivenessDetector`. **No official React Native SDK.** Expo needs a small native module wrapping the Swift and Android components (community write-ups exist), so it needs EAS development builds, not Expo Go. [AWS docs](https://docs.aws.amazon.com/rekognition/latest/dg/face-liveness.html), [Amplify UI](https://ui.docs.amplify.aws/react/connected-components/liveness), [Expo bridge write-up](https://dev.to/olawalethefirst/how-i-bridged-aws-face-liveness-to-expo-with-a-native-module-2o49) | Android, iOS and Web SDKs. React Native claimed by third parties (**unverified**; confirm with HyperVerge). [overview](https://javajack.github.io/broking-kyc/vendors/verification/hyperverge/) | REST APIs (liveness on a submitted image; face match 0–1 score). **No React Native or web capture SDK found.** [face liveness](https://www.cashfree.com/docs/secure-id/biometric-kyc/face-liveness), [face match](https://www.cashfree.com/docs/secure-id/biometric-kyc/face-match) |
| Liveness type                  | Active: the face moves into an oval, plus a coloured-light sequence (`FaceMovementAndLightChallenge`), or faster without the lights. **Not the "front, left, right" head turns in the brief**, and the oval and lights can't be customised. [challenge settings](https://aws.amazon.com/about-aws/whats-new/2025/07/amazon-rekognition-face-liveness-accuracy-improvements-challenge-setting)                                                                                                                                                                            | Passive and active (per vendor)                                                                                                                                                                 | Passive, single image                                                                                                                                                                                                                                                               |
| Anti-spoofing certification    | AWS states **iBeta ISO/IEC 30107-3 PAD Level 1 and 2** passed. [FAQ](https://docs.aws.amazon.com/rekognition/latest/dg/face-liveness-faq.html)                                                                                                                                                                                                                                                                                                                                                                                                                           | ISO 30107-3 Level 2 (iBeta) per third parties (**unverified**)                                                                                                                                  | Not found                                                                                                                                                                                                                                                                           |
| India region                   | **Face Liveness and Rekognition in Mumbai (`ap-south-1`)** per the AWS FAQ and endpoints. [endpoints](https://docs.aws.amazon.com/general/latest/gr/rekognition.html)                                                                                                                                                                                                                                                                                                                                                                                                    | India-HQ; residency to confirm in the contract (**unverified**)                                                                                                                                 | Indian company; residency to confirm (**unverified**)                                                                                                                                                                                                                               |
| Face data storage and deletion | No S3 bucket set means the reference and audit images return as bytes and the session data expires (3-minute session id). Collections store **face vectors, not images**; `DeleteFaces` removes them; encrypted at rest. [encryption](https://docs.aws.amazon.com/rekognition/latest/dg/security-data-encryption.html), [session settings](https://docs.aws.amazon.com/rekognition/latest/APIReference/API_CreateFaceLivenessSessionRequestSettings.html)                                                                                                                | Vendor-held; terms by contract                                                                                                                                                                  | Vendor-held; terms by contract                                                                                                                                                                                                                                                      |
| Face dedupe (1:N)              | Yes: `IndexFaces` and `SearchFacesByImage`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Yes: a "Face Deduplication API" exists. [page](https://hyperverge.co/in/integrations-marketplace/hyperverge-face-deduplication-api/)                                                            | Not found                                                                                                                                                                                                                                                                           |
| Cost per check                 | Liveness **US$0.015** (first 500k a month, US East rate; Mumbai rate **unverified**); CompareFaces, IndexFaces and Search about US$0.001 per image; face storage US$0.00001 per face per month. [pricing](https://aws.amazon.com/rekognition/pricing/)                                                                                                                                                                                                                                                                                                                   | **Not public.** Figures from ₹1–2 to US$0.20 per check (**unverified**). [Capterra](https://www.capterra.in/software/218874/fintech-platform)                                                   | **Not public**                                                                                                                                                                                                                                                                      |
| Fit with our stack             | Already our moderation provider (`@aws-sdk/client-rekognition` approved; same AWS account)                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | New vendor, sales contract                                                                                                                                                                      | New vendor; we'd still need a capture SDK                                                                                                                                                                                                                                           |

### Recommendation: AWS Rekognition (Mumbai)

| Purpose                 | API                                                                 |
| ----------------------- | ------------------------------------------------------------------- |
| Liveness                | Face Liveness (`FaceMovementAndLightChallenge`)                     |
| 1:1 match               | `CompareFaces` (live reference image vs the stored reference photo) |
| Dedupe and banned faces | One collection, `IndexFaces` and `SearchFacesByImage`               |

The reasons:

- It is the only option with **official web plus iOS and Android SDKs, an India region,
  documented deletion and certification, and public pricing**.
- It reuses the provider and account we already have.

The costs:

- **The mobile native module.** An Expo module wraps the Amplify liveness views, which means
  EAS development builds and a native dependency to keep updated (AWS can block old SDK
  versions).
- **The challenge shape is AWS's, not "front, left, right".**

**HyperVerge** is the fallback, behind the same port, if you get a better quote or need head
turns.

### Port and dev adapter

Everything sits behind a `FaceVerification` port in safety:

- `createLivenessSession`
- `getLivenessResult`
- `compareFaces`
- `indexFace`
- `searchFace`
- `deleteFace`

The **dev adapter** is deterministic: liveness passes unless the test name says "spoof", and
matches come from test fixtures. So all of Stage 3 is built and tested without an AWS
account.

### Client credentials for the liveness stream

**No Cognito.** The API issues **short-lived STS credentials**:

- They come from a role allowed only `rekognition:StartFaceLivenessSession`.
- They are scoped by a session policy and last 15 minutes.
- They are passed to the Amplify component's custom credentials provider on web, iOS and
  Android.

This needs `@aws-sdk/client-sts` on the API.

## 2. Recommendation: SMS OTP (India)

**MSG91**, behind an `SmsSender` port in identity (`sendOtp(e164, code)`):

- A **dev adapter** logs the code, like the email one does today.
- MSG91 is called with `fetch`, so **no SDK** is needed.
- It is widely used in India, with OTP and SMS APIs that take the DLT entity and template ids.
- Price: **about ₹0.16–0.25 per SMS plus 18% GST** (third-party reports of MSG91's rate card,
  **unverified**; confirm at msg91.com/in/pricing). [Message Central](https://www.messagecentral.com/blog/sms-otp-pricing-india)

Alternatives behind the same port: Gupshup, Fast2SMS, Twilio Verify (the most expensive in
India).

### TRAI DLT registration (owner)

Every business SMS in India must be sent from a registered entity, header and template.
[MSG91 DLT FAQ](https://msg91.com/help/dlt-registration-in-india/dlt-faqs),
[step-by-step](https://www.smsgatewaycenter.com/blog/dlt-registration-step-by-step-guide-india/)

1. **Register as a Principal Entity** on one operator's DLT portal (Jio, Airtel, Vi or BSNL;
   one registration works across operators). Documents:
   - company PAN
   - GST certificate or certificate of incorporation
   - a letter on letterhead authorising the signatory
   - the signatory's ID

   Fee: about **₹5,900 including GST**, one-time (one source, **unverified**; confirm on the
   portal). You receive a **Principal Entity ID**.

2. **Register a header** (sender ID, 6 letters, for example `VOUCHA`), category
   transactional / service-implicit.
3. **Register a content template** for the OTP, containing the brand name, for example
   "`{#var#}` is your Vouch verification code. It expires in 10 minutes. Do not share it.
   - Vouch". MSG91 allows 1–2 variables per template. You receive a **template id**.
     Approval can take about 3 days or more.
4. **Link the entity in MSG91**, so MSG91 sends with your PE ID and template id.
5. **Where the values go:**
   - The MSG91 auth key goes into **Render env (staging and production) as a secret**.
   - The PE ID, template id and sender go into Render env as plain variables.
   - **Never in chat.**

## 3. New dependencies, migrations, contracts, events, env

### New dependencies (need approval; exact versions, each at least two weeks old)

| Package                                                                                                    | Where                                                          | Why                                                                                                      |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `@aws-sdk/client-sts@3.1169.0`                                                                             | api                                                            | Short-lived, scoped credentials for the liveness stream                                                  |
| `@aws-amplify/ui-react-liveness@3.7.0`, `aws-amplify@6.22.1`, `@aws-amplify/ui-react@6.15.6`               | web                                                            | `FaceLivenessDetector`, lazy-loaded on the verification route only (the initial JS budget is unaffected) |
| `expo-screen-capture@58.0.6`                                                                               | mobile                                                         | Android `FLAG_SECURE` on chat, profile and photo screens; iOS screenshot listener                        |
| Amplify UI Liveness: Swift package `amplify-ui-swift-liveness`, Android `com.amplifyframework.ui:liveness` | mobile (local Expo module `apps/mobile/modules/face-liveness`) | Native liveness views. Not npm packages; exact versions pinned at build (at least two weeks old)         |
| `expo-updates@58.0.21`                                                                                     | mobile                                                         | Already approved; installed when Phase 15 resumes                                                        |

No other new packages:

- Phone numbers: **India-only E.164** (`+91` followed by 10 digits starting 6–9) in
  `packages/domain`, so `libphonenumber` isn't needed.
- Chat rules, safety-tip patterns and AES-GCM use built-in code and `node:crypto`.

### Migrations (all additive or expand-only; nothing destructive)

**identity**

- `users`:
  - `verification_method` (`college_email` \| `id_card`); backfill sets `pending_review` to
    `id_card` and the rest to `college_email`. The one approved-ID-card case is read through
    a new published view, `safety.verification_outcomes_v`. There is no beta data yet.
  - `email_enc`, `phone_enc` (bytea, AES-256-GCM, with key id)
  - `phone_hmac` (unique)
  - `phone_verified_at`
  - `graduation_status`
- `banned_phones` (like `banned_emails`).
- `security_actions` (single-use "this wasn't me" tokens, hashed, expiring).
- `pii_access_log` (every decryption: purpose, actor, target, time; append-only by trigger).

**profiles**

- `profiles`: `only_my_college` boolean, plus `hidden_reason` (`report`, `graduation`,
  `verification_request`, `priority_report`).
- `candidates_v` exposes `only_my_college`.

**safety**

- `verification_reviews`: `reference_photo_key`, `liveness_frame_key`, `id_back_image_key`,
  `face_id`, `dedupe_hits` (jsonb), `stated` (name, DOB, college, grad year snapshot), and
  `decision_reason` (exists).
- `face_checks`: attempts per user per day, outcome and score. No images.
- `reports`: `category` (the new reason set), `priority`, `sla_due_at`, `case_id`.
- `cases`: priority investigations and SLA timers.
- `chat_flags`: the flagged message plus 5 context messages, the rule id and the case.
- `warnings`: user-facing, delivered and acknowledged.
- `appeals`: one per ban, status and decision.
- `verification_requests`: `request_verification`, with its deadline and outcome.
- `lawful_requests`, `lawful_disclosures` (append-only by trigger) and `legal_holds`.
- `grievances`: public form, acknowledgement and resolution SLA.

**platform**

- `deletion_tasks` respects legal holds (erasure is deferred, not skipped).

### Contract additions (additive only; new routes, new optional fields)

**Identity**

- `POST /v1/auth/phone/otp` and `POST /v1/auth/phone/verify` (Path 2)
- `signup.gradYear` becomes **required by the clients** for new Path 1 accounts. It stays
  optional in the contract, so old clients aren't broken; the server requires it for new
  sign-ups after a flag date.
- `signup.biometricConsent`
- `POST /v1/auth/security/not-me`
- `POST /v1/me/reverify/otp` and `POST /v1/me/reverify` (graduation)

**Cards and profiles**

- `ProfileCard.verification` (`college` \| `id`) and `ProfileCard.collegeShortName`
- `OwnProfile.onlyMyCollege`, `OwnProfile.graduation`
- `PATCH` of the discovery preferences gains `onlyMyCollege`

**Safety (users)**

- Reference photo upload URLs.
- Face-check session and result.
- The ID-card front and back upload replaces the selfie; the old submit still works.
- `GET /v1/me/warnings`, acknowledge.
- Appeals: submit and status, with an appeal-only token.
- `GET /v1/me/conversations/{id}/export` (the reporter's own conversation).

**Public**

- `POST /v1/public/grievances` (Turnstile, no sign-in).

**Admin panels**

- Priority cases
- Chat flags
- Appeals
- Verification requests
- Lawful requests (admin role only)
- Grievances

**Report reasons gain:** `threat`, `blackmail_extortion`, `sexual_content`, `nudity`,
`intimate_image`, `suspected_minor`. The existing `underage` and `inappropriate_content`
stay valid and map to the new categories.

**Errors:** `SIGNED_IN_ELSEWHERE`, `FACE_CHECK_FAILED`, `FACE_CHECK_LIMIT`,
`PHONE_IN_USE`, `ACCOUNT_BANNED` (reason category added), `APPEAL_EXISTS`,
`REVERIFICATION_REQUIRED`.

**Socket event:** `auth.revoked` with `{ reason: 'signed_in_elsewhere' | 'signed_out' | 'banned' }`.

### Events (new, versioned v1)

| Event                       | From → to                        | Purpose                                                       |
| --------------------------- | -------------------------------- | ------------------------------------------------------------- |
| `user.signed_in.v1`         | identity → notifications         | New-device login alert (email and push)                       |
| `session.revoked.v1`        | identity → (gateway via emitter) | Disconnects the old sockets                                   |
| `message.flagged.v1`        | chat → safety                    | Rule match: the message plus 5 context messages, never others |
| `user.warned.v1`            | safety → notifications           | In-app warning delivery                                       |
| `verification.requested.v1` | safety → profiles, notifications | Hide the profile, ask for a face check                        |
| `appeal.decided.v1`         | safety → identity                | Unban, or keep the ban                                        |
| `legal_hold.changed.v1`     | safety → identity, platform      | Pause or resume erasure                                       |
| `profile.graduation_due.v1` | profiles → notifications         | Graduation reminder                                           |

Existing events gain optional fields only (for example, `user.created.v1` gains
`verificationMethod`).

### Env vars (secrets marked 🔒; nothing is pasted in chat)

**PII encryption**

- `PII_ENCRYPTION_KEY` 🔒 (32 bytes, base64)
- `PII_KEY_ID`
- `PHONE_HMAC_SECRET` 🔒

**SMS**

- `SMS_PROVIDER` (`dev` \| `msg91`)
- `MSG91_AUTH_KEY` 🔒
- `MSG91_TEMPLATE_ID`, `DLT_ENTITY_ID`, `SMS_SENDER_ID`

**Face**

- `FACE_PROVIDER` (`dev` \| `rekognition`)
- `FACE_AWS_ACCESS_KEY_ID`, `FACE_AWS_SECRET_ACCESS_KEY` 🔒
- `FACE_AWS_REGION` (`ap-south-1`), `FACE_COLLECTION_ID`, `FACE_LIVENESS_CLIENT_ROLE_ARN`
- `FACE_MATCH_SIMILARITY` (95), `FACE_DUPLICATE_SIMILARITY` (90), `LIVENESS_MIN_CONFIDENCE` (90)
- `FACE_CHECK_ATTEMPTS_PER_DAY` (3)

**Graduation**

- `GRADUATION_DATE` (`07-01`), `GRADUATION_REMINDER_DAYS` (30)

**Safety**

- `REQUEST_VERIFICATION_DAYS` (10)
- `REPORT_INVESTIGATE_REPORTERS` (5), `REPORT_INVESTIGATE_DAYS` (30), `REPORTER_MIN_ACCOUNT_DAYS` (3)
- `PRIORITY_REVIEW_HOURS`, `NCII_ACTION_HOURS`, `NCII_ALERT_HOURS`

**Grievances**

- `GRIEVANCE_ACK_HOURS` (24), `GRIEVANCE_RESOLVE_DAYS`
- `GRIEVANCE_OFFICER_NAME`, `GRIEVANCE_OFFICER_EMAIL` (placeholders until C1)

**Retention**

- `LEGAL_RETENTION_DAYS` (180)

**Sessions**

- `SESSION_REVOCATION_CACHE_SECONDS` (60)

The NCII and grievance defaults depend on section 7, item 1.

## 4. Data flow, retention, DPDP notes and threat model

### Data flow and retention (all configurable; all marked for lawyer review)

| Data                      | Collected at          | Stored where                                       | Encrypted                 | Who can read                                                       | Deleted                                                               |
| ------------------------- | --------------------- | -------------------------------------------------- | ------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------- |
| College email             | Sign-up (Path 1)      | `identity.users.email_hmac` plus `email_enc`       | HMAC; AES-256-GCM         | Decrypt only for login alerts, appeals and lawful requests; logged | `LEGAL_RETENTION_DAYS` after account deletion                         |
| Personal email            | Path 2                | Same                                               | Same                      | Same                                                               | Same                                                                  |
| Phone (E.164)             | Path 2                | `phone_hmac` plus `phone_enc`                      | HMAC; AES-256-GCM         | Same                                                               | Same                                                                  |
| Liveness video and frames | Face check            | Provider session only; never stored by us          | —                         | —                                                                  | **Immediately** (session expires; `AuditImagesLimit` 0; no S3 output) |
| Best liveness frame       | Face check            | R2 private `verification/…`, encrypted             | AES-256-GCM before upload | Assigned moderator (signed URL, logged)                            | **At the decision** (or 30 days if pending; see section 7, item 4)    |
| Face template             | After liveness passes | Rekognition collection (Mumbai), vectors only      | Provider-encrypted        | Server only                                                        | With the account (unless under legal hold); `DeleteFaces`             |
| Reference photo           | Path 2 step f         | R2 private, encrypted                              | AES-256-GCM               | Moderators (logged); the 1:1 match                                 | With the account (unless under legal hold)                            |
| ID card (front and back)  | Path 2 step i         | R2 private                                         | Encrypted (new)           | Moderators (logged)                                                | **30 days after the decision** (exists)                               |
| Verification records      | Review                | `safety.verification_reviews`                      | —                         | Moderators                                                         | `LEGAL_RETENTION_DAYS` after deletion                                 |
| Flagged chat messages     | Rule match            | `safety.chat_flags` (only the flag plus 5 context) | —                         | Moderators (flagged items only)                                    | 1 year after the case closes                                          |
| Unflagged messages        | —                     | Not copied                                         | —                         | —                                                                  | —                                                                     |
| Lawful disclosures        | Admin tool            | `safety.lawful_disclosures` (append-only)          | Package encrypted at rest | Admins                                                             | Per law (lawyer to set)                                               |
| Grievances                | Public form           | `safety.grievances`                                | Contact email encrypted   | Grievance officer, admins                                          | 1 year after closure (lawyer to set)                                  |

### DPDP notes (for the lawyer; not legal advice)

- **Consent:** consent must be free, specific and itemised. The new notice (`2026-12-draft`)
  names each new purpose: phone, encrypted contact data, the reference photo, face data, the
  ID card, chat scanning, lawful disclosure and retention.
  - Biometric consent is **separate and explicit**. Refusing it means Path 2 can't continue,
    since it's the verification method, so the notice must say so plainly.
  - There's no liability-waiver language.
- **Children:** the Rules require verifiable parental consent for anyone under 18. We refuse
  under-18s at sign-up; ID review plus the face-age check reduce mistakes. Suspected minors
  get priority review and are hidden immediately.
  [DPDP Rules summary](https://www.india-briefing.com/news/dpdp-rules-2025-india-data-protection-law-compliance-40769.html)
- **Retention:** retention beyond the purpose needs a legal basis (`LEGAL_RETENTION_DAYS`,
  legal holds). The lawyer sets the values.
- **Significant Data Fiduciary:** a later designation could add a DPIA, audits and a DPO.
  Building the access log and DPIA-ready documentation now keeps that cheap.
- **Processors and transfer:** AWS (Mumbai), MSG91 and Resend are added to the processor list.
  Face data stays in India by choice.

### Threat model (STRIDE-style, the new surface only)

| Threat                          | Example                               | Mitigation                                                                                                                                                                           |
| ------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Liveness spoofing               | Printed photo, screen replay, mask    | Certified PAD (iBeta L1/L2), the light challenge, a server-side confidence threshold, 3 attempts a day, and the server reads results itself (never trusts the client)                |
| Deepfake or injected video      | Virtual camera                        | The provider's injection detection (AWS streams from its own SDK); human review of the best frame; dedupe; the right to re-request verification                                      |
| Reference photo of someone else | Uploading a celebrity's or ex's photo | Liveness must match the reference photo, and a moderator compares the ID by eye                                                                                                      |
| ID-card misuse                  | A stolen or borrowed ID               | The moderator compares the face to the ID; dedupe across accounts; reports trigger `request_verification`                                                                            |
| Email or phone OTP abuse        | SMS pumping, enumeration              | Turnstile; per-number, per-IP and per-device limits; daily caps; India-only numbers; identical responses for unknown and existing; an SMS spend alert                                |
| Account takeover                | A stolen session                      | Single login; live revocation on every request and socket; new-device alerts; "this wasn't me" signs out everywhere and asks for re-verification                                     |
| Mass reporting                  | A brigade hides a rival               | Only eligible reporters count (active, verified, 3+ days); a burst detector for linked reporters; priority categories reviewed, not auto-banned                                      |
| False flags from chat scanning  | "I'll kill you lol"                   | It never blocks; flags go to humans; rules are reviewed                                                                                                                              |
| Insider misuse (moderators)     | Browsing chats or IDs                 | Moderators see only flagged items; every image view and decryption is logged; signed URLs expire in 5 minutes                                                                        |
| Insider misuse (lawful tool)    | An admin exports someone's identity   | Admin role only; a mandatory request record and uploaded order; append-only disclosure log plus audit; a second-admin approval (recommended, section 7, item 7); an export watermark |
| Key compromise                  | The PII key leaks                     | A key id in each ciphertext, a rotation script, the key only in Render secrets, HMACs separate from encryption keys                                                                  |
| Enumeration via grievances      | Probing whether accounts exist        | The public form never reveals account state; Turnstile; rate limits                                                                                                                  |

## 5. Owner setup items (each secret goes into Render or GitHub, never into chat)

| #   | Item                                                                                                                                                                                                                                                                                                                            | Where it goes                                                                                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V1  | **AWS (existing account), region `ap-south-1`:** an IAM user `vouch-face` with `rekognition:CreateFaceLivenessSession`, `GetFaceLivenessSessionResults`, `CompareFaces`, `IndexFaces`, `SearchFacesByImage`, `DeleteFaces`, `CreateCollection`, `DescribeCollection` on the collection, plus `sts:AssumeRole` on the role in V2 | Access key and secret into **Render env (staging and production) as secrets** `FACE_AWS_ACCESS_KEY_ID` / `FACE_AWS_SECRET_ACCESS_KEY`                                  |
| V2  | **IAM role `vouch-face-liveness-client`:** a trust policy allowing `vouch-face` to assume it, and permission **only** `rekognition:StartFaceLivenessSession`                                                                                                                                                                    | The role ARN into Render env (not a secret)                                                                                                                            |
| V3  | **MSG91 account plus TRAI DLT** (section 2): Principal Entity, header, OTP template, MSG91 linked to the PE ID                                                                                                                                                                                                                  | `MSG91_AUTH_KEY` into Render env as a secret; template id, PE ID and sender as plain variables                                                                         |
| V4  | **PII and phone keys:** run `node scripts/gen-secrets.js` locally (it gains these keys)                                                                                                                                                                                                                                         | `PII_ENCRYPTION_KEY`, `PHONE_HMAC_SECRET` into Render env secrets. **Back up the PII key in your password manager:** losing it means losing the encrypted contact data |
| V5  | **Grievance officer** (C1): name and email                                                                                                                                                                                                                                                                                      | Render env `GRIEVANCE_OFFICER_NAME` / `GRIEVANCE_OFFICER_EMAIL` (not secrets)                                                                                          |
| V6  | **Resend plan:** the free tier is 3,000 emails a month and 100 a day; login alerts and grievance acknowledgements may exceed it                                                                                                                                                                                                 | Billing only                                                                                                                                                           |
| V7  | **Lawyer review:** the notice `2026-12-draft`, biometric consent text, the retention table, `LEGAL_RETENTION_DAYS`, NCII and grievance SLAs, the lawful-request runbook                                                                                                                                                         | Documents                                                                                                                                                              |
| V8  | (Optional) A HyperVerge quote, to compare                                                                                                                                                                                                                                                                                       | —                                                                                                                                                                      |

V1–V3 are needed only at the end of Stage 3 for **real-service tests**. Everything is built and
tested earlier with the dev adapters.

## 6. Cost

Assumptions: ₹85 per US$; 18% GST on AWS India billing; MSG91 at ₹0.20 plus GST
(**unverified**).

**Mumbai prices confirmed in Stage 3** (AWS Price List API, `AmazonRekognition` offer for
`ap-south-1`, published 2026-09-11):

- Face Liveness: **US$0.018 per check** for the first 500k a month, US$0.015 from 500k to 3M,
  US$0.012 above. The plan assumed the US East rate of US$0.015, so Mumbai is 20% higher.
- Group 1 image APIs (`CompareFaces`, `IndexFaces`, `SearchFacesByImage`): **US$0.00125 per
  image** for the first 1M a month.
- Face vectors stored: **US$0.000012 per face per month** (US$0.012 per 1,000).

The table below uses these rates. (The aws.amazon.com pricing page itself was not reachable
from the build environment; the Price List API is AWS's machine-readable source for the same
prices.)

### Per Path 2 sign-up

| Item                               | Typical (1.3 attempts) | Worst (3 face checks, 3 SMS) |
| ---------------------------------- | ---------------------- | ---------------------------- |
| Phone OTP (MSG91)                  | ₹0.31                  | ₹0.71                        |
| Email OTP (Resend)                 | ~₹0                    | ~₹0                          |
| Face Liveness (US$0.018)           | ₹1.99                  | ₹4.59                        |
| CompareFaces (US$0.00125)          | ₹0.14                  | ₹0.32                        |
| IndexFaces plus SearchFacesByImage | ₹0.24                  | ₹0.43                        |
| Storage (R2, face vectors)         | <₹0.01                 | <₹0.01                       |
| **Total, with GST**                | **≈ ₹3.1**             | **≈ ₹7.0**                   |

Human review time is the real cost: about 3–5 minutes of a moderator per Path 2 sign-up.

### Per month at beta scale

Assumptions: 2,000 sign-ups a month, 20% on Path 2, 5% `request_verification`.

| Item                                    | Cost                                                       |
| --------------------------------------- | ---------------------------------------------------------- |
| Path 2 checks (400 sign-ups)            | ≈ ₹1,240                                                   |
| Verification requests (100 face checks) | ≈ ₹210                                                     |
| Login-alert and acknowledgement email   | Resend Pro ≈ US$20 ≈ ₹1,700 (if the free tier is exceeded) |
| SMS for Path 2 only                     | Included above                                             |
| **Recurring**                           | **≈ ₹3,150 a month**                                       |
| One-time DLT                            | ≈ ₹5,900 (**unverified**)                                  |

## 7. Legal and technical risks, with my recommendations

1. **⚖️ Takedown and grievance timelines have tightened.** Secondary sources report the **IT
   (Intermediary) Amendment Rules 2026** (G.S.R. 120(E), notified 10 Feb 2026, in force 20 Feb
   2026). [Lexology](https://www.lexology.com/library/detail.aspx?g=3e894ffc-4e0b-4487-a5e9-015d490d45d3), [iPleaders](https://blog.ipleaders.in/it-rules-2026/)

   | Timeline                                   | Your brief | Reported 2026 rule |
   | ------------------------------------------ | ---------- | ------------------ |
   | Non-consensual intimate or morphed imagery | 24 h       | **2 hours**        |
   | General grievance resolution               | 15 days    | **7 days**         |
   | Government or court takedown orders        | —          | **3 hours**        |

   I couldn't check the gazette text. **Recommendation:** default `NCII_ACTION_HOURS=2`,
   `GRIEVANCE_RESOLVE_DAYS=7` and lawful takedown orders at 3 hours, all configurable, and
   have your lawyer confirm. **This is a legal question for you:** a 2-hour clock needs
   someone on call, including at night.

2. **Liveness challenge shape.** AWS's certified challenge is an oval plus lights, not "front,
   left, right". A home-made head-turn check would be weaker. **Recommendation:** accept the
   AWS challenge and update the product wording to "a short live face check". If head turns
   are essential, use HyperVerge behind the same port.
3. **React Native has no official AWS SDK.** We maintain a small Expo native module (Swift and
   Kotlin wrappers), so development builds are needed. **Recommendation:** accept it, pin the
   Amplify versions, and add an EAS build check to CI. The web uses the official React
   component.
4. **The best liveness frame vs "delete frames immediately".** Moderators need the best frame
   to compare by eye, but your rule says frames are deleted immediately. **Recommendation:**
   keep **only** the single best frame, encrypted, **until the moderator's decision**, then
   delete it. The provider session and all other frames are never stored. Please confirm.
5. **Biometric consent withdrawal.** If a Path 2 user withdraws consent, their template must be
   deleted, and they can no longer be "ID verified". **Recommendation:** withdrawal deletes the
   template and reference photo and returns the account to `pending_review`, with a clear
   warning before they confirm.
6. **Chat scanning is a new purpose for messages.** It must be in the notice and reviewed by the
   lawyer. Hinglish rules will produce false positives. **Recommendation:** it never blocks,
   stores nothing for unflagged messages, and has rules versioned in code with tests, plus a
   per-rule precision count in the admin panel.
7. **Lawful-request tool (insider risk).** **Recommendation:** in addition to admin-only:
   - a **second admin approves** before any decrypted export (a two-person rule)
   - exports expire in 24 hours
   - every package is watermarked with the request id
   - the runbook requires checking the request's authenticity (an official channel and a
     callback) before acting
8. **Single login across web and mobile.** Signing in on the web logs the phone out, and push
   stops until they sign back in. That's your decision. **Recommendation:** make it a config
   value (`SESSIONS_MAX=1`) so it can be relaxed later without code changes.
9. **Encrypting existing emails "at next login".** Accounts that never log in again stay
   without `email_enc`, so login alerts can't reach them. There are no real users yet, so the
   impact is nil.
10. **Ban evasion by face** depends on the template collection. Templates of banned users must
    be **kept while the ban is active** (an exception to "delete with the account"), under
    the legal-retention rule. Please confirm.
11. **"Only my college" vs clusters.** Students at small colleges may see empty decks.
    **Recommendation:** default off, with a note in the toggle.
12. **Graduation hiding** depends on `gradYear`, which existing accounts don't have.
    **Recommendation:** ask existing Path 1 users for it at their next app open (one screen),
    with no hiding until it's given.
13. **Web screenshots** can't be blocked. We show the same warning text in the web app's
    footer of chat and profile, and say so in the report.
14. **Android `FLAG_SECURE`** may show black screens on some devices (screen sharing, some
    Pixels). **Recommendation:** apply it only on chat, profile and photo screens, as you
    asked.
15. **Cost spikes from SMS pumping.** **Recommendation:**
    - India numbers only
    - a hard daily SMS cap (`SMS_DAILY_CAP`) that alerts and fails closed
    - a Grafana alert on SMS volume

## 8. What I will build (six stages)

| Stage              | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Foundations** | Contracts, migrations and backfill. A **PII crypto port** (AES-256-GCM, key id, rotation script, decrypt-with-purpose plus access log). Phone HMAC and E.164. **Single login:** a new login revokes all other families; a Redis-cached revocation check (falls back to Postgres) on every authenticated request and socket event; old sockets kicked via the emitter with `signed_in_elsewhere`; the client message. ADRs 0017 and 0026 updated. **New-device login alerts:** `user.signed_in.v1` → email and push, plus the "this wasn't me" flow |
| **2. Path 1**      | `verification_method` on cards; "College verified ✓" badge and college chip (web, mobile); the "only my college" preference, filter step and settings toggle; graduation: `gradYear` at sign-up, the reminder job, hiding plus re-verification by college-email OTP, a banner in matches and chats                                                                                                                                                                                                                                                 |
| **3. Path 2**      | An `SmsSender` port (dev plus MSG91), personal-email OTP only on this path, phone OTP, biometric consent, the reference photo (encrypted), the `FaceVerification` port (dev plus Rekognition), liveness sessions with scoped STS, 1:1 match, dedupe search to review, ID front and back, the extended moderator review view, approval → "ID verified ✓". Web (lazy-loaded liveness) and mobile (Expo module) screens                                                                                                                               |
| **4. Safety**      | New categories, priority queue and SLA timers, NCII and suspected-minor immediate hide, eligible-reporter thresholds plus the burst detector, chat scanning (`message.flagged.v1`), warnings delivered in-app, appeals with an appeal-only token, `request_verification`, ban evasion by phone and face, victim-help screens plus own-conversation download, in-chat safety tips (`packages/domain` patterns), screenshot protection                                                                                                               |
| **5. Legal**       | The lawful-request tool (admin-only, two-person approval, append-only disclosures, legal hold), the public grievance and takedown form plus acknowledgement email plus queue with SLAs, privacy notice `2026-12-draft` plus biometric consent, retention jobs and `docs/data-model.md`                                                                                                                                                                                                                                                             |
| **6. Hardening**   | Authz-matrix tests for every new route, abuse tests (OTP pumping, mass reporting, replay of liveness results), mutation checks on the security-critical domain code, a clean-clone build, CI, before/after screenshots of the new screens, the Phase 15A report                                                                                                                                                                                                                                                                                    |

### ADRs I expect to write

| ADR  | Topic                                                   |
| ---- | ------------------------------------------------------- |
| 0029 | Verification methods and badges                         |
| 0030 | PII encryption and decryption logging                   |
| 0031 | Single login and live revocation (amends 0017 and 0026) |
| 0032 | Face verification provider and biometric data           |
| 0033 | Report categories, priority and thresholds              |
| 0034 | Chat scanning                                           |
| 0035 | Warnings, appeals and verification requests             |
| 0036 | Lawful requests and legal hold                          |
| 0037 | Grievances and takedowns                                |
| 0038 | Graduation re-verification                              |

**What I will NOT build:**

- Profile-photo-vs-face checks (never)
- Automatic ID-vs-face matching (never)
- Head-turn liveness of our own
- Real-provider tests before your V1–V3 items
- Anything in Phase 15

**Files and modules I expect to touch:**

- `packages/contracts` (`http`, `events`, `env`, `common`)
- `packages/domain` (phone, safety-tip patterns)
- `apps/api/src/modules/{identity,profiles,discovery,safety,chat,notifications,admin}`
- `apps/api/src/platform/{auth,ws}.js`
- new migrations per module
- `packages/features-core`, `apps/web`, `apps/mobile` (plus `modules/face-liveness`), `apps/admin`
- `packages/i18n` (privacy notice `2026-12-draft`)
- `docs/adr/0029…0038`, `docs/data-model.md`, `docs/runbooks/lawful-requests.md`,
  `docs/OPERATIONS.md`, `docs/PROGRESS.md`

## 9. Decisions I need from you before starting

1. **Takedown and grievance timelines** (section 7, item 1): use the reported 2026 rule
   defaults (2 h NCII, 7 days grievances, 3 h orders)? _Recommendation: yes, pending your
   lawyer._
2. **Liveness provider and challenge** (section 1 and section 7, item 2): AWS Rekognition with
   its oval-and-light challenge? _Recommendation: yes; HyperVerge as the fallback._
3. **Best liveness frame kept until the decision** (section 7, item 4)? _Recommendation: yes._
4. **Banned-user face templates kept while the ban is active** (section 7, item 10)?
   _Recommendation: yes._
5. **Two-admin approval for lawful exports** (section 7, item 7)? _Recommendation: yes._
6. **New dependencies** listed in section 3? _Recommendation: approve as listed._

**How I will verify it:**

- Unit tests (domain), API tests with Testcontainers, and a contract test for every new route
  and event.
- Invariants: no unflagged message copied; every decryption logged; nothing erased under a
  legal hold.
- The authz matrix extended to every new route; abuse tests.
- Web e2e: Path 1 badges and filter, Path 2 with the dev face adapter, single-login kick,
  report to priority case, appeal.
- Mobile typecheck, export and screenshots; the bundle budget; CI green after each stage.

**Branch:** `claude/lucid-rubin-foq2uj`, restarted from `main` once PR #11 is merged.

➡️ Reply **"Approved: start Phase 15A"** to begin, with your answers to section 9, or tell me what
to change.
