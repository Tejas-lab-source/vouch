# 0032 — Face verification provider and biometric data (Path 2)

- Status: Accepted (owner, Phase 15A Start Plan and approval of 2026-11-28)
- Phase: 15A, Stage 3. Banned-user templates and appeals: Stage 4. Withdrawal and the notice:
  Stage 5.

## Context

Some students have no college email. Path 2 lets them in with:

- a personal email
- a phone
- a short live face check matched to a reference photo
- both sides of their student ID, reviewed by a moderator

The owner chose AWS Rekognition Face Liveness in Mumbai, with HyperVerge as the fallback
behind the same port. The product wording is "a short live face check".

## Decision

### The port and its adapters

`FaceVerification` (safety) has these operations:

- `createLivenessSession`
- `getLivenessResult`
- `compareFaces`
- `searchFace`
- `indexFace`
- `deleteFace`
- `clientCredentials`

There are two adapters:

- **Dev** (the default): deterministic, with no network and no AWS. A liveness check passes
  unless it is simulated as a spoof. The same bytes count as the same face, and
  `DEV_OTHER_FACE` marks someone else's face. Production refuses it (env contract).
- **Rekognition** (`ap-south-1`):
  - Face Liveness with `FaceMovementAndLightChallenge` and `AuditImagesLimit: 0`, so AWS keeps
    no audit images and the best frame comes back as bytes.
  - `CompareFaces` for the 1:1 match.
  - One collection, `FACE_COLLECTION_ID`, created on first use. It holds face vectors, not
    images, with the user id as `ExternalImageId`.
  - Client credentials come from STS `AssumeRole` on `FACE_LIVENESS_CLIENT_ROLE_ARN`. They last
    15 minutes, and a session policy allows only `rekognition:StartFaceLivenessSession`. There
    is no Cognito, and no long-lived key ever reaches a browser or a phone.

HyperVerge would be a third adapter on the same port.

### The flow (every step checked on the server, in order)

1. A Path 2 sign-up gives the separate biometric consent (`signup.biometricConsent: true`,
   stored as the consent purpose `biometric`).
2. Phone OTP (ADR 0039).
3. The reference photo: a presigned upload, then sealed with the PII key (ADR 0030); the plain
   upload is deleted. It is never shown on the profile.
4. The face check: `FACE_CHECK_ATTEMPTS_PER_DAY` (3) attempts a day.
   - The server reads the result itself; nothing from the client is trusted.
   - It passes when liveness ≥ `LIVENESS_MIN_CONFIDENCE` (90) and the match with the
     reference photo ≥ `FACE_MATCH_SIMILARITY` (95).
   - The one-face-one-account search (≥ `FACE_DUPLICATE_SIMILARITY`, 90) does **not** refuse:
     it records possible duplicates, and whether they are banned, for the moderator.
   - **Possible ban evasion** (owner, 2026-11-30): a duplicate with an active ban, checked
     again when the review is shown and decided.
     - The review is marked "possible ban evasion" at the top of the moderator's view.
     - It is never rejected automatically, because of twins and false matches.
     - Approval is refused (`BAN_EVASION_OVERRIDE_REQUIRED`) unless the moderator ticks an
       explicit override and writes a reason (`overrideBanEvasion: true`, `reason`).
     - The reason and the moderator are kept on the review
       (`ban_evasion_override_reason`, `_by`). The audit entry is
       `verification.approve_ban_evasion_override`; audit details never hold notes.
   - A banned phone number is refused at the code step (`ACCOUNT_BANNED`, no SMS sent). This
     check runs before "number in use", so a banned person's number is refused as banned.
   - A result is recorded once; a replay or a concurrent request answers the stored outcome.
5. The ID's front and back: sealed on submit (a new endpoint, `createIdDocumentUploads`; the
   Phase 10 ID-and-selfie endpoint is unchanged).
6. The moderator's review shows:
   - the face scores, what the student stated (college, graduation year, age), the phone
     status and the possible duplicates
   - each encrypted image, opened one at a time and decrypted on the server, with every view
     written to `platform.pii_access_log` and the audit log
7. On approval the face is indexed (a template) and the account becomes active: "ID verified".

### The web fallback (owner addition)

If the native module is missing or errors, the app offers "Finish your face check on the web":

- a single-use link to `/verify/face#token=…`, valid 15 minutes (`FACE_WEB_FALLBACK_TTL_MINUTES`)
- bound to this account and to one attempt
- only a hash of the token is stored
- the token is in the URL fragment, so it never reaches a server log

Sign-up is never blocked by the native module (`runNativeFaceCheck`).

### Clients

- **Web:** Amplify's `FaceLivenessDetectorCore` is lazy-loaded on the verification routes only,
  so initial JS stays at 172.8 KB of the 200 KB budget.
- **Mobile:** an Expo module (`apps/mobile/modules/face-liveness`) wraps Amplify's Swift and
  Android views. It needs EAS development builds.
- The dev provider shows clearly labelled "simulate" buttons instead of the camera.
- **Pinned** (owner-approved):
  - `@aws-amplify/ui-react-liveness` 3.7.0, `aws-amplify` 6.22.1, `@aws-amplify/ui-react` 6.15.6
  - `amplify-ui-swift-liveness` 1.6.0 (released 2026-11-06)
  - `com.amplifyframework.ui:liveness` 1.13.0 (2026-10-23)
  - `@aws-sdk/client-sts` 3.1169.0
- CI has an EAS build job for the module; it runs when the owner sets the `EXPO_ACCESS_TOKEN` GitHub secret.

### Biometric data: what is kept, and for how long (marked for the lawyer)

| Data                | Where                                                          | Kept                                                                                                                                  |
| ------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Reference photo     | R2 private, sealed                                             | With the account; deleted at erasure (and on biometric withdrawal, Stage 5)                                                           |
| Best liveness frame | R2 private, sealed                                             | Only until the moderator decides, then deleted; at most `PENDING_FRAME_MAX_DAYS` (30) if never submitted                              |
| Face template       | Rekognition collection (a vector) plus `safety.face_templates` | While the account exists; **while a ban is active** for a banned user (plus legal hold); **deleted at once on unban** or a won appeal |
| ID front and back   | R2 private, sealed                                             | 30 days after the decision (as Phase 10)                                                                                              |
| Face check rows     | `safety.face_checks` (scores only, no images)                  | With the account                                                                                                                      |

### The face AWS key (V1)

The key belongs to a separate IAM user, `vouch-face`. It is not the moderation key. It has
least privilege, limited to `ap-south-1`:

- `rekognition:CreateFaceLivenessSession`, `GetFaceLivenessSessionResults`, `CompareFaces`,
  `IndexFaces`, `SearchFacesByImage`, `DeleteFaces`, `CreateCollection` on
  `arn:aws:rekognition:ap-south-1:<account>:collection/vouch-faces*`, with the liveness actions
  on `*`
- the condition `aws:RequestedRegion = ap-south-1`
- `sts:AssumeRole` on the client role only

The client role `vouch-liveness-client` trusts only `vouch-face`. Its policy allows only
`rekognition:StartFaceLivenessSession` in `ap-south-1`.

**Rotation**, every 90 days or at once if leaked:

1. Create a second access key for `vouch-face`.
2. Put it in Render as `FACE_AWS_ACCESS_KEY_ID` / `FACE_AWS_SECRET_ACCESS_KEY` and redeploy.
3. Check `/ready` and one face check.
4. Deactivate the old key, then delete it a day later.

Nothing else changes: the client role and collection stay. The same procedure is in
`docs/OPERATIONS.md`, "Rotate keys".

### Price (confirmed in Stage 3)

From the Mumbai Price List API, published 2026-09-11:

- Face Liveness: US$0.018 per check for the first 500k a month
- Group 1 image APIs: US$0.00125
- face vectors: US$0.000012 per face per month

That is about ₹3.1 per typical Path 2 sign-up with GST (`docs/phases/PHASE-15A.md`, section 6).

## Consequences

- Path 2 is built and tested end to end with the dev provider
  (`test/modules/phase15a/path2.integration.test.js`).
- The Rekognition adapter's real-AWS test runs only when the owner's keys are set
  (`test/modules/phase15a/providers.test.js`).
- The native module needs an EAS build to be exercised. Until the `EXPO_ACCESS_TOKEN` GitHub secret is set, the CI job
  skips with a notice, and the web fallback covers the phone.
- AWS can block old liveness SDK versions; the pins are updated together.
