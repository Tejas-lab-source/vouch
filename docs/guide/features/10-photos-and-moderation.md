# Feature 10 · Photos and moderation

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Members add 2 to 6 profile photos. Each photo goes through the API, is resized to two sizes, and is
checked for nudity, violence, hate symbols and possible minors before anyone else can see it. A
photo is **approved**, **rejected** or **held for a human moderator**. Members can delete photos
and change their order.

Real-life example: it is like handing a photo to a shop to be printed. The shop resizes it, checks
it, and only then puts it in the window.

## 2. Status and flag

**Status: Working.** No flag. Which checker runs depends on the env setting
`MODERATION_PROVIDER` (code default `dev`):

| Value         | What happens                            | Where it is used                   |
| ------------- | --------------------------------------- | ---------------------------------- |
| `dev`         | A fake checker for local work and tests | Code default                       |
| `rekognition` | AWS Rekognition labels and age estimate | `render.yaml`                      |
| `manual`      | Every photo waits for a moderator       | `render.free.yaml` (the free plan) |

Thresholds (code defaults): `MODERATION_REJECT_CONFIDENCE` 80, `MODERATION_REVIEW_CONFIDENCE` 50,
and `MODERATION_MINOR_AGE` 18. Limits: `PHOTOS_MAX` 6, `UPLOAD_MAX_BYTES` 10 MB, and
`UPLOAD_URL_TTL_SECONDS` 600.

## 3. What the user sees

1. On the Photos step or the Profile page (`PhotoManager`), they pick a photo.
2. A tile shows "Preparing…", then "Uploading…", then "Checking…".
3. Usually within seconds it turns into the photo. If it is held for review, the tile says
   pending. If it is rejected, it says why and can be removed.
4. They can drag photos to reorder them, or delete one.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant W as Web (PhotoManager)
  participant A as API media
  participant S as Storage
  participant Q as Worker (media queue)
  participant M as safety content check
  participant P as profiles
  W->>A: POST /v1/media/uploads {contentType, sizeBytes}
  A-->>W: uploadId
  W->>A: PUT /v1/media/uploads/{id}/content (bytes)
  A->>S: write uploads/raw/{id}
  W->>A: POST /v1/media/uploads/{id}/confirm
  A->>A: outbox photo.uploaded.v1
  Q->>Q: job media.processImage
  Q->>S: read raw, write 2 WebP sizes
  Q->>M: check (approve, review or reject)
  Q->>S: publish photos/... (when approved)
  Q->>P: photo.approved.v1, profile status updated
  W->>A: GET /v1/me/profile (polling)
  A-->>W: photo status approved
```

## 5. Full code flow

1. **Web:** `apps/web/src/features/photo-manager/PhotoManager.jsx` uses `usePhotoUploads`
   (`packages/features-core/src/photos/index.js`), which runs **`uploadPhoto`** for each file:
   - `io.prepare(file)` resizes the image in the browser so its longest side is at most
     `MAX_EDGE` (2048 px), using `fitWithin`.
   - `createUpload` → `POST /v1/media/uploads`.
   - `sendMediaContent` → `uploadMediaContent` → `PUT /v1/media/uploads/{id}/content` with the
     bytes. The device never talks to the storage service directly.
   - `confirmUpload` → `POST /v1/media/uploads/{id}/confirm`.
   - It then polls `getMyProfile` every second, for up to 60 seconds, until the photo is no
     longer `pending`.
2. **Create:** `apps/api/src/modules/media/application/uploads.js` → `makeUploadUseCases` →
   `createUpload` (idempotent) → `create`:
   - The size must be at most `UPLOAD_MAX_BYTES` → otherwise `FILE_TOO_LARGE`.
   - In a transaction, `lockKey(tx, 'media:uploads:{userId}')` stops two parallel requests from
     both passing the limit. `countsTowardLimit` counts live uploads. If there are already
     `PHOTOS_MAX`, the answer is `PHOTO_LIMIT_REACHED`.
   - It inserts a row in `media.uploads` with status `pending` and key `uploads/raw/{id}`
     (`keys.raw`).
3. **Send bytes:** `apps/api/src/modules/media/application/direct.js` → `makeDirectUploads` →
   `uploadContent`:
   - The upload must be yours and still `pending` (`CONFLICT` otherwise).
   - `checkImageBytes` reads the first bytes (the "magic number") to find the real type. HEIC
     and other formats get a clear message from `otherPhotoFormat`. The real type must match
     the type given at create.
   - `storage.write(rawKey, bytes)`. If storage fails → `STORAGE_UNAVAILABLE` (logged by
     `storageFailed`).
4. **Confirm:** `confirmUpload` → `storage.head(rawKey)` → `judgeConfirm`
   (`apps/api/src/modules/media/domain/upload.js`). No object → `UPLOAD_NOT_UPLOADED`. Already
   confirmed → it returns the current status. Otherwise `markUploaded` and emit
   **`photo.uploaded.v1`**.
5. **Listeners of `photo.uploaded.v1`:**
   - Media `onPhotoUploaded` (`apps/api/src/modules/media/adapters/events/consumers.js`) adds the
     job `media.processImage` with `jobId: process-{uploadId}`, so it is never queued twice.
   - Profiles `onPhotoUploaded` (`apps/api/src/modules/profiles/application/events.js`) adds a
     `pending` row in `profiles.photos` at the next free position (`nextPhotoPosition`) and runs
     `applyChange`.
6. **Process:** `apps/api/src/modules/media/application/process.js` → `makeProcessing` →
   `processUpload` (called by the job in `apps/api/src/modules/media/adapters/jobs/process-image.js`):
   - Locks the row, sets `processing` and makes a random `photoKey` (`startProcessing`).
   - Reads the raw bytes and checks the type again. A mismatch → `rejectAndClean` with
     `not_an_image`.
   - `images.process(raw)` (sharp, `apps/api/src/modules/media/adapters/image/sharp.js`) makes
     WebP variants `w1080` and `w400` and removes metadata such as GPS location.
   - It writes the variants to `uploads/processed/…` (`keys.staging`).
   - **Content check:** `contentCheck.check` → `createPipelineContentCheck`
     (`apps/api/src/modules/media/adapters/content-check/pipeline.js`). It runs every step of the
     `safety.contentChecks` pipeline and keeps the **strictest** answer. If no step answers, it
     throws, so a photo is never approved without a check ("fail closed").
   - The safety step uses the provider chosen in `apps/api/src/modules/safety/adapters/wiring.js`
     (`dev`, `manual` or `rekognition` from `apps/api/src/modules/safety/adapters/moderation/`)
     and **`judgeModeration`** (`apps/api/src/modules/safety/domain/moderation.js`). A blocked
     label (`BLOCKED_LABELS`) at 80% or more → reject. At 50% or more → review. A face that may
     be under 18 → always review, never reject. The `manual` provider always says review.
   - **Reject** → `rejectAndClean` → `markRejected`, emit `photo.rejected.v1`, and delete files.
   - **Review** → `holdForReview` writes the variants under `review/…` (`keys.review`) and sets
     `in_review`.
   - **Approve** → `publish` writes the public files `photos/{photoKey}/{id}_1080.webp` and
     `_400.webp` (`keys.photo`) with long cache headers, then `markApproved` and emits
     **`photo.approved.v1`** with the keys. The raw and staging files are removed.
7. **Listeners of the result:**
   - Profiles `onPhotoResult` sets the photo to `approved` or `rejected` with its keys, runs
     `applyChange` (the profile can now become active), clears the card cache and queues the
     privacy reconcile job ([feature 11](11-profile-privacy.md)). If the member deleted the
     photo in the meantime, it releases the upload instead.
   - Discovery `onPhotoApproved` queues a deck rebuild.
   - Safety `onPhotoRejected` (`apps/api/src/modules/safety/application/moderation.js`) records
     rejections for `moderation` reasons. Too many in the time window (`isRepeatOffence`) opens a
     system report.
   - Clubs and events listen too, but only for their own image purposes.
8. **Moderator:** `GET /v1/admin/photo-reviews` → admin `listPhotoReviews`;
   `POST /v1/admin/photo-reviews/{id}/decision` → `decidePhoto` → safety `decidePhoto` →
   media `resolveReview`, which publishes or rejects the held photo and writes an audit row. The
   hourly job `media.reviewAlert` (schedule `media.review-alert`) warns when photos wait too long.
9. **Delete and reorder:** `DELETE /v1/me/photos/{id}` → `profiles.deleteMyPhoto` marks it
   `deleted`, and after the commit deletes the files (`media.deleteObjects`,
   `media.releaseUpload`). `PUT /v1/me/photos/order` → `profiles.reorderMyPhotos` needs every
   current photo exactly once.
10. **Cleanup:** the daily job `media.retentionTick` (schedule `media.retention-tick`) removes
    old unfinished uploads (`purgeUploads`).

## 6. Data flow with fake examples

`POST /v1/media/uploads` with `{ "contentType": "image/jpeg", "sizeBytes": 812345 }`. Answer:

```json
{
  "uploadId": "0b6c…",
  "url": "https://storage.example/…",
  "headers": { "content-type": "image/jpeg", "content-length": "812345" },
  "expiresAt": "2026-12-30T10:10:00.000Z"
}
```

The web client ignores `url` and sends the bytes to `/v1/media/uploads/{id}/content` instead.

`photo.approved.v1` payload (shortened):
`{ "photoId": "0b6c…", "uploadId": "0b6c…", "userId": "…", "keys": { "w1080": "photos/k9…/0b6c…_1080.webp", "w400": "photos/k9…/0b6c…_400.webp" } }`.

## 7. Tables and Redis keys

`media.uploads`, `profiles.photos`, `safety.photo_rejections`, `safety.reports`,
`platform.outbox` and `admin.audit_log`. Storage keys: `uploads/raw/`, `uploads/processed/`,
`review/` and `photos/`. Redis: the BullMQ `media` queue and the card cache.

## 8. External services

- File storage: S3-compatible, Cloudflare R2 or Supabase. See
  [02-tech-and-services](../02-tech-and-services.md).
- AWS Rekognition `DetectModerationLabels` and `DetectFaces`, when the provider is
  `rekognition`.
- If storage is down, upload fails with `STORAGE_UNAVAILABLE`. If the checker fails, the job
  retries, and the photo is never approved without a verdict.

## 9. Security checks and limits

- The type is checked from the bytes, twice, not from the file name.
- Images are re-encoded, which removes hidden data such as GPS location.
- At most `PHOTOS_MAX` (6) live uploads, enforced under a lock.
- Fail closed: no verdict means no approval.
- A possible minor always goes to a human.
- Public photo paths contain a random key, so they cannot be guessed.

## 10. What can go wrong

| Problem                    | Code                      | User sees                                                          |
| -------------------------- | ------------------------- | ------------------------------------------------------------------ |
| File too big               | `FILE_TOO_LARGE`          | A size error on the tile                                           |
| HEIC or another format     | `UNSUPPORTED_MEDIA_TYPE`  | "HEIC photos are not supported. Choose a JPEG, PNG or WebP photo." |
| Already 6 photos           | `PHOTO_LIMIT_REACHED`     | The limit message                                                  |
| Storage down               | `STORAGE_UNAVAILABLE`     | "Try again"                                                        |
| Too busy                   | `TEMPORARILY_UNAVAILABLE` | "Too many photos are being sent right now. Try again in a minute." |
| Rejected                   | —                         | The tile shows rejected                                            |
| Still in review after 60 s | —                         | The tile stays pending                                             |

## 11. Tests that cover it

- `apps/api/test/modules/media/use-cases.test.js`, `domain.test.js`, `direct.test.js` and
  `image-processor.test.js`.
- `apps/api/test/modules/media/verification-upload.integration.test.js`.
- `apps/api/test/modules/profiles/photos.integration.test.js`.

## 12. Summary

1. The client resizes the photo, creates an upload, sends the bytes to the API and confirms.
2. `photo.uploaded.v1` queues `media.processImage`.
3. The job re-encodes the photo to WebP and asks the safety checker. The strictest verdict wins.
4. Approved photos are published, rejected ones are deleted, and unsure ones wait for a moderator.
5. Profiles updates the photo status and the profile can become active.
