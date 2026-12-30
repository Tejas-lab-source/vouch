# Feature 03 · Student ID card check

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

A student sends photos of both sides of their college ID card. A moderator looks at them next to
the live face check and approves or rejects. Approval makes the account a **verified student**.
This is used in two ways: to sign up without a college email ("Path 2"), or later, by a
face-verified member who wants the "student verified" status ("upgrade").

## 2. Status and flag

**Status: Working, but needs a moderator.** Parts depend on settings:

| Way in                                           | Switch                                                                                            | Code default                                                                                                                 |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Sign-up with any email + ID card ("Path 2")      | `ID_CARD_FALLBACK` env; sent to apps as `auth.id_card` by `apps/api/src/platform/config-route.js` | `true`, **but** `auth.id_card` is forced to `false` while face sign-up ([feature 02](02-sign-up-face-check.md)) is available |
| Face account adds its ID ("upgrade")             | none (open to active face accounts)                                                               | on                                                                                                                           |
| Older ID + selfie upload (`createIdCardUploads`) | none                                                                                              | API only; no web or mobile screen calls it                                                                                   |

`render.free.yaml` sets `ID_CARD_FALLBACK=false`, so on the free plan the Path 2 sign-up is hidden;
only the upgrade is used. Production values are not visible from the code.

## 3. What the user sees

**Path 2 sign-up:** on `/sign-in` press "No college email? Sign up with your student ID" → any email → code →
details with a college list and the biometric consent → `/verify`: phone (if needed), reference
photo, live face check, then **ID front and back** → "Your ID is being reviewed".

**Upgrade:** a face-verified member opens `/verify?upgrade=1` (from a "Become a verified student"
prompt) → a fresh live face check → ID front and back → "being reviewed". After approval they get
the "student verified" status and can use student-only parts.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  actor S as Student
  participant W as Web (VerifyPage)
  participant A as API safety
  participant B as Private bucket
  participant M as Moderator (Admin app)
  participant Q as Worker
  S->>W: picks ID front and back
  W->>A: POST /v1/verification/id-documents/uploads
  A->>A: needs a passed face check with a frame
  A-->>W: submissionId + two uploadIds
  W->>A: PUT /v1/verification/uploads/{id} (front), then back
  A->>B: sealed images
  W->>A: POST /v1/verification/id-card {submissionId}
  A->>A: insert safety.verification_reviews (pending)
  W-->>S: "being reviewed"
  M->>A: approve (Admin verification queue)
  A->>A: verification.decided.v1 (+ student_confirmed.v1 for upgrade)
  Q->>Q: identity: pending_review → active, or confirm student
```

## 5. Full code flow

1. **`apps/web/src/pages/verify/VerifyPage.jsx` → `VerifyPage`** reads `?upgrade=1` and asks
   `nextVerificationStep(status, { upgrade })` (in `packages/features-core/src/verification/index.js`)
   which step to show. The ID step comes after a passed face check.
2. **`useVerification` → the `uploadId` mutation** (same file):
   - `photoIo.prepare` makes each picked image a JPEG on the device.
   - `createIdDocumentUploads` → `POST /v1/verification/id-documents/uploads` with the type and size
     of both sides.
3. **`apps/api/src/modules/safety/application/path2.js` → `makePath2` → `createIdDocumentUploads`**
   - A moderator's face-check request (`mode === 'request'`) → `FORBIDDEN`.
   - `stores.path2.latestFaceCheck`: must be `passed` and still hold its frame, else "Finish the live
     face check first."
   - An ID already pending → `CONFLICT` "Your ID is already being reviewed."
   - `checkFile` for both (size `UPLOAD_MAX_BYTES`, JPEG/PNG/WebP types).
   - `imageSlot` twice: keys `verification/{submissionId}/id` and `/id-back`, each a Redis record
     `safety:vimg:{uploadId}` (1 h).
   - Redis `safety:idcard:{submissionId}` (1 h) remembers both upload ids, the path
     (`face_upgrade` or `path2`) and the face check id.
4. **`sendVerificationImage`** sends each side with `PUT /v1/verification/uploads/{uploadId}`;
   **`storeVerificationImage`** checks, re-encodes, seals and writes it (same as feature 02, step 10).
5. **`submitIdCard`** → `POST /v1/verification/id-card`.
   **`apps/api/src/modules/safety/application/moderation.js` → `submitIdCard`**:
   - Same submission again → answers `pending` (safe to retry).
   - Reads `safety:idcard:{submissionId}`; another user's id → `NOT_FOUND`.
   - Upgrade: `assertCanUpgrade` (an active face account). Path 2: `assertAwaitingReview`.
   - `path2Flow.sealSubmission` (`path2.js`) checks both images were stored and moves the face check's
     frame and scores (similarity, liveness, duplicate hits) onto the review.
   - Inserts a row in `safety.verification_reviews` (`status: 'pending'`). One pending review per
     user (unique index) → `CONFLICT`.
6. **Moderator** (see [feature 35](35-admin-verification-queues.md)): the Admin "Verifications"
   panel lists reviews (`listVerificationReviews`). Sealed images have no URL; they are fetched
   decrypted one by one (`verificationImage`), and each view is logged in
   `platform.pii_access_log` and the admin audit log.
7. **`moderation.js` → `decideVerification`** (one transaction):
   - Not pending → `CONFLICT`.
   - Upgrade approval needs `confirmedCollegeId` ("Choose the college the student ID shows.").
   - If a same-face account has an active ban (possible ban evasion), approval needs
     `overrideBanEvasion` and a written reason, else `BAN_EVASION_OVERRIDE_REQUIRED`.
   - `stores.verifications.decide`, then emits `verification.decided.v1`; for an upgrade also
     `verification.student_confirmed.v1` (and an extra audit row if the college was corrected).
   - Records the staff action in `admin.audit_log` (`recordAudit`).
8. **Events:**
   - Identity `makeOnVerificationDecided` (`apps/api/src/modules/identity/application/ban.js`):
     approved and `pending_review` → `active`.
   - Identity `makeOnStudentConfirmed`: a face account gets `confirmStudent(userId, collegeId)`.
   - Profiles `onStudentConfirmed` (`apps/api/src/modules/profiles/application/events.js`): if the
     college was corrected, the profile moves to the new college and decks are rebuilt.
   - No push is sent for the decision: only identity and profiles listen to
     `verification.decided.v1`. The student sees the result on the verify screen.
9. **"Student verified"** is computed by `studentVerifiedOf`
   (`apps/api/src/modules/identity/application/sessions.js`): active **and** method
   `college_email` or `id_card`. A face account counts after `confirmStudent` (see
   [feature 05](05-student-status-and-graduation.md)).

## 6. Data flow with fake examples

```json
{
  "front": { "contentType": "image/jpeg", "sizeBytes": 412000 },
  "back": { "contentType": "image/jpeg", "sizeBytes": 398000 }
}
```

Answer: `{ "submissionId": "…", "front": { "uploadId": "…", "url": "https://api.example/v1/verification/uploads/…", "method": "PUT", "headers": { "content-type": "image/jpeg" } }, "back": { … }, "expiresAt": "…" }`

Submit: `{ "submissionId": "…" }` → `{ "status": "pending" }`.

The ID images are sealed and kept in the private bucket; only a moderator can open them, one at a
time, and every opening is logged.

## 7. Tables and Redis keys

`safety.verification_reviews`, `safety.face_checks` (read), `safety.bans` (read),
`identity.users`, `platform.pii_access_log`, `admin.audit_log`, `platform.outbox`; Redis
`safety:idcard:{submissionId}` and `safety:vimg:{uploadId}` (1 h each).

## 8. External services

Only the S3-compatible private bucket (and AWS Rekognition for the face check that must come
first).

## 9. Security checks and limits

- An ID can only be sent after a passed live face check, so the face on the ID can be compared.
- Images are sealed, private and opened only with a logged purpose.
- Nothing is approved or rejected automatically; ban-evasion approvals need a written override.
- One pending review per person.

## 10. What can go wrong

| Problem                       | Code                                                          | User sees                                      |
| ----------------------------- | ------------------------------------------------------------- | ---------------------------------------------- |
| No passed face check          | `VERIFICATION_STEP_MISSING` (made by `missing` in `path2.js`) | `upload.error.step`                            |
| Already pending               | `CONFLICT`                                                    | "Your ID is already being reviewed."           |
| Photo too big or wrong type   | `FILE_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE`                    | `upload.error.*`                               |
| Images not sent before submit | `UPLOAD_NOT_UPLOADED`                                         | `upload.error.again`                           |
| Rejected by moderator         | —                                                             | The status shows rejected; they may send again |

## 11. Tests that cover it

- `apps/api/test/modules/phase30/student-lock.integration.test.js` (upgrade and student-only locks).
- `apps/api/test/modules/safety/moderation.integration.test.js` (reviews and decisions).
- `apps/api/test/modules/identity/use-cases.test.js`: "a Path 2 sign-up needs the separate
  biometric consent…", "needs a known college for an ID-card sign-up".
- `apps/web/e2e/path2.spec.js`.

## 12. Summary

1. After a passed live check, the student uploads both sides of their ID.
2. Images are sealed in the private bucket; a pending review row is created.
3. A moderator views them (logged) and approves or rejects.
4. Approval emits `verification.decided.v1` (and `student_confirmed.v1` for upgrades).
5. Identity activates the account or marks it a verified student.
