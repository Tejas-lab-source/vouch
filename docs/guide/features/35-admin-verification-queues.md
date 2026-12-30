# Feature 35 · Admin verification queues

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

These are the staff screens where people check identity by eye. There are three queues:
**verification reviews** (ID cards and face sign-ups), **face check requests** (a moderator asked
a member to prove it is really them) and **failed face templates** (a technical step that failed).
Admins also have a **face sign-up status** screen that says why new face sign-ups are on or off.

## 2. Status and flag

**Status: Working.** No flag of its own. The queues fill only when the features that feed them
are on: face sign-up ([feature 02](02-sign-up-face-check.md), switched off by default) and ID-card
verification ([feature 03](03-id-card-verification.md)). Code defaults: `REQUEST_VERIFICATION_DAYS`
10 and `PENDING_FRAME_MAX_DAYS` 30. Moderators and admins can use the queues. Face sign-up status
is for admins only.

## 3. What the user sees

**Staff:**

1. **Verification reviews:** a list of pending reviews. Opening one shows the sealed images (ID
   front and back, selfie, reference photo, liveness frame), plus any "same face" hits. Choose
   Approve or Reject (with a reason). Approving a `face_upgrade` also needs the confirmed college.
2. **Face check requests:** a member's best frame from a live check, next to their profile photos.
   Choose Pass or Fail, with a note.
3. **Failed face templates:** checks whose template failed every retry, with a Retry button.
4. **Face sign-up status:** "available" or a list of blocks, for example `flag_off`.

**The member:**

5. After a request, they see a notice "Please verify it's you" ([feature 31](31-safety-help-and-notices.md))
   and their profile is hidden until the check passes or a moderator decides.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant M as Moderator
  participant A as API admin
  participant S as safety module
  participant P as Postgres
  participant O as Private storage
  participant E as Events
  M->>A: GET /v1/admin/verification-reviews
  A->>S: listVerificationReviews
  M->>A: GET /v1/admin/verification-reviews/{id}/images/selfie
  A->>S: verificationImage
  S->>O: read sealed image
  S->>P: pii_access_log and audit
  S-->>M: decrypted image
  M->>A: POST /v1/admin/verification-reviews/{id}/decision {approve}
  A->>S: decideVerification
  S->>P: update review, audit
  S->>E: verification.decided.v1
  E->>E: identity activates the account, profiles updates
```

## 5. Full code flow

All five admin use cases are thin wrappers in `apps/api/src/modules/admin/application/admin.js`
(`reader` or `action`, role `moderator` unless noted). The work is done in the safety module.

**Verification reviews:**

1. `GET /v1/admin/verification-reviews` → `listVerificationReviews` →
   `moderation.listVerificationReviews` (`apps/api/src/modules/safety/application/moderation.js`).
   Each row is shaped by `reviewView`. Sealed images have no URL. Older images get a short signed
   URL from `media.privateObjects.signedUrl`. Path 2 rows get extra data from
   `path2Flow.reviewExtras`.
2. `GET /v1/admin/verification-colleges` → `listVerificationColleges`: the colleges for the
   "confirmed college" picker.
3. `GET /v1/admin/verification-reviews/{id}/images/{kind}` → `getVerificationImage` →
   `verificationImage` (`apps/api/src/modules/safety/application/path2.js`). `kind` is `id_front`,
   `id_back`, `selfie`, `reference` or `liveness`. The image is decrypted, logged in
   `platform.pii_access_log` (purpose `verification_review`, actor `staff`) and audited. The admin
   app shows it with `apps/admin/src/features/sealed-images/SealedImages.jsx`.
4. `POST /v1/admin/verification-reviews/{id}/decision` → `decideVerification`
   (`moderation.js`). `NOT_FOUND` if missing and `CONFLICT` if already decided. For a
   `face_upgrade`, `confirmedCollegeId` is required (`VALIDATION_FAILED`). If a "same face"
   account has an active ban, approval needs `overrideBanEvasion` and a written reason
   (`BAN_EVASION_OVERRIDE_REQUIRED`). Nothing is rejected automatically. It emits
   `verification.decided.v1`, which identity and profiles consume. The full path is in
   [feature 03](03-id-card-verification.md).

**Face check requests:**

5. A moderator asks for a check from a report: `requestVerification`
   (`apps/api/src/modules/safety/application/cases.js`). One open request per user. The profile
   is hidden, and the request is due in `REQUEST_VERIFICATION_DAYS` (10). It emits
   `verification.requested.v1`, and notifications (`onVerificationRequested`) sends the member the template `verification.request`.
6. The member does a live check. When it passes, `cases.js` sets the request to `in_review` for
   Path 1 (liveness only, so a person must compare by eye), or `passed` for Path 2 (already
   matched with the sealed reference photo, so the hide is lifted with `profiles.lift`). The check
   is never matched against profile photos by a machine.
7. `GET /v1/admin/verification-requests` → `listVerificationRequests`, and
   `GET /v1/admin/verification-requests/{id}/image` → `getVerificationRequestImage` →
   `requestImage` (decrypted, logged and audited).
8. `POST /v1/admin/verification-requests/{id}/decision` → `decideVerificationRequest` →
   `decideRequest` with `pass` or `fail` and a note. A possible ban evasion needs
   `overrideBanEvasion`. The note is kept on the request, never in the audit details. The frame is
   deleted after the decision, or after `PENDING_FRAME_MAX_DAYS` (30) by the retention job.

**Failed face templates:**

9. `GET /v1/admin/face-templates/failed` → `listFaceTemplateFailures` →
   `path2Flow.listFailedTemplates`: checks whose template failed every retry (no images, no
   personal data).
10. `POST /v1/admin/face-templates/{id}/retry` → `retryFaceTemplate` →
    `path2Flow.retryFailedTemplate` (safe to repeat, audited `verification.face_template_retried`).
    The minute job `safety.faceTemplateTick` then tries again.

**Face sign-up status (admin):**

11. `GET /v1/admin/face-signup` → `getFaceSignupStatus` calls the combined check
    (`apps/api/src/platform/face-signup.js`) and returns `available`, `blocks` and
    `minAppVersion`. The admin app shows it with
    `apps/admin/src/features/face-signup-status/FaceSignupStatus.jsx`.

## 6. Data flow with fake examples

```json
{ "decision": "approve", "confirmedCollegeId": "c-1…" }
```

```json
{ "decision": "pass", "note": "Frame matches the profile photos." }
```

Face sign-up status: `{ "available": false, "blocks": ["flag_off"], "minAppVersion": "…" }`.

## 7. Tables and Redis keys

`safety.verification_reviews`, `safety.verification_requests`, `safety.face_checks`,
`safety.face_templates`, `safety.face_links`, `safety.bans` (read), `platform.pii_access_log`
and `admin.audit_log`. Sealed images live in private storage, not in tables.

## 8. External services

Private object storage for the sealed images. The face service (AWS Rekognition in production)
for template retries. See [feature 02](02-sign-up-face-check.md).

## 9. Security checks and limits

- Every image view is decrypted on the server, logged in the PII access log and audited.
- Ban evasion is never decided by a machine. A person must override it with a reason.
- A face check is never matched against profile photos automatically.
- Frames are deleted after the decision, or after 30 days at most.
- Role checks: face sign-up status is admin-only.

## 10. What can go wrong

| Problem                           | Code                            | Staff sees                            |
| --------------------------------- | ------------------------------- | ------------------------------------- |
| Already decided                   | `CONFLICT`                      | Refresh the queue                     |
| Same face as a banned account     | `BAN_EVASION_OVERRIDE_REQUIRED` | Must tick override and write a reason |
| `face_upgrade` without a college  | `VALIDATION_FAILED`             | Pick the confirmed college            |
| Image gone (deleted by retention) | `NOT_FOUND`                     | No image                              |

## 11. Tests that cover it

- `apps/api/test/modules/phase10/admin.integration.test.js`.
- `apps/api/test/modules/phase15a/safety-cases.integration.test.js` and
  `apps/api/test/modules/phase15a/hardening.integration.test.js`.
- `apps/api/test/modules/admin/roles.test.js` (who may use which queue).
- `apps/admin/test/face-signup-status.test.jsx`.

## 12. Summary

1. Staff check ID cards and face sign-ups in the verification review queue.
2. Moderators can ask a member for a live face check, and compare it by eye.
3. Failed face templates can be retried by staff.
4. Every image view is decrypted, logged and audited.
5. Ban evasion is never decided automatically.
