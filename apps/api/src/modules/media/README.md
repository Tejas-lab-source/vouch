# media

Photo uploads, and the image worker that checks, cleans, resizes and moderates them. Since ADR
0146 the apps send every image to the API over the signed-in session (no browser-to-storage
upload, so no storage CORS or CSP host is needed); the API checks the real type and size and
writes it. Storage is Cloudflare R2 or Supabase Storage in production and SeaweedFS locally (ADR
0012).

## Public API (`api.js`)

| Function                            | What it does                                                                                   |
| ----------------------------------- | ---------------------------------------------------------------------------------------------- |
| `deleteObjects(keys)`               | Deletes objects under `photos/` or `uploads/` (other keys are refused). Idempotent             |
| `releaseUpload(uploadId, userId)`   | Forgets one upload (a deleted photo) and deletes all its objects, even mid-processing          |
| `resolveReview(uploadId, decision)` | The moderation queue's decision (`approve` or `reject`) on a photo held for review; idempotent |
| `photoUrl(key)`                     | `CDN_BASE_URL` + key                                                                           |

Upload purposes: `profile_photo`, `post_image` (`posts/`), `club_logo` and `club_cover` (`clubs/`; a cover is at most 5 MB and must be a wide banner, checked
by the clubs consumer; at most 4 open uploads), `event_cover`
(`events/`, Phase 23 follow-up; at most 6 open uploads) are processed and published as WebP variants
after the content check. `club_proof` and `event_organiser_doc` (at most 3 open) are **private
documents**: stored raw under `verification/club-proof/` or `verification/event-organiser/`, never
processed, emitted or served; the owning module reads one once with `takeProof(uploadId, userId,
purpose)` and stores it sealed. Unused private documents are deleted with the retention sweep.

Phase 10 adds:

- `listInReview({ afterId, limit })`: photos waiting for review, with 5-minute signed URLs of
  the held variants
- `privateObjects`: write, exists, read, a signed read and delete, only under `verification/`
  (reference photos, live-check frames, ID-card images). They are never public. With
  `R2_PRIVATE_BUCKET` set (ADR 0146) every write goes to that private bucket; reads and deletes
  look there first and then in the main bucket, so older objects stay readable.
- `prepareVerificationImage(bytes)` (ADR 0146): checks the size and real type (HEIC and AVIF are
  refused by name), then rotates, strips all metadata and re-encodes as JPEG at most 2048 px, in
  memory. At most 2 images are decoded at once and 8 wait; more get `TEMPORARILY_UNAVAILABLE`
  (a 512 MB instance). The safety module encrypts the result before it is stored.
- The job `media.reviewAlert` (hourly): `vouch_photo_reviews_overdue` and an error log while
  any photo has been in review for more than 48 hours.

## HTTP routes (contracts in `packages/contracts/src/http/media.js`)

| Route                                 | Auth | Use case                                                             |
| ------------------------------------- | ---- | -------------------------------------------------------------------- |
| `POST /v1/media/uploads`              | user | `createUpload`: an upload row with the exact size and type           |
| `PUT /v1/media/uploads/{id}/content`  | user | `uploadContent` (ADR 0146): the image bytes, checked and stored      |
| `POST /v1/media/uploads/{id}/confirm` | user | `confirmUpload`: checks the object (HEAD), emits `photo.uploaded.v1` |

The client PUTs the file to `uploadMediaContent` (body: the image, at most `UPLOAD_MAX_BYTES`).
The API refuses an empty body or an image whose real type differs from the one started
(`UNSUPPORTED_MEDIA_TYPE`, with `details.format` for HEIC or AVIF), a larger one
(`FILE_TOO_LARGE`), and a finished upload (`CONFLICT`); a storage failure is
`STORAGE_UNAVAILABLE`, logged with its code only. Confirm refuses with `UPLOAD_NOT_UPLOADED`
unless the stored object matches. `createUpload` still returns a presigned `url` for older
app builds; the current apps never use it.

## Events

- **Emits:** `photo.uploaded.v1` (confirm), `photo.approved.v1` and `photo.rejected.v1`
  (worker). The photo id is the upload id.
- **Consumes:** `photo.uploaded.v1` queues `media.processImage` (job id `process-{uploadId}`);
  `user.deleted.v1` deletes the user's upload rows and every object they own.

## Jobs (queue `media`)

- **`media.processImage`**, concurrency `IMAGE_WORKER_CONCURRENCY` (default 1, for a 512 MB
  instance). Steps, each safe to retry:
  1. Mark `processing` and choose the photo key once (`media.uploads.photo_key`).
  2. Read the raw object; the magic bytes must match the declared type (`not_an_image`).
  3. sharp: refuse over `IMAGE_MAX_PIXELS` (`too_large`); auto-rotate; strip all metadata
     (EXIF including GPS, XMP, ICC); WebP at 1080 and 400 px wide, never upscaled, quality
     `IMAGE_WEBP_QUALITY`. Each width is its own pipeline, so JPEG and WebP use shrink-on-load.
  4. Write both variants to the private `uploads/processed/` prefix and run the `ContentCheck`
     port on the 1080 px one, with its bytes: the `safety.contentChecks` pipeline (Phase 7).
     `review` keeps the variants under the private `review/` prefix and marks the upload
     `in_review` (its owner sees the photo as pending) until `resolveReview` decides.
  5. Approved: write `photos/{photoKey}/{photoId}_{1080|400}.webp` (immutable cache headers),
     then mark approved and emit, then delete the private objects. Rejected: mark rejected and
     emit, then delete the private objects; nothing is ever written under `photos/`.
  6. If the upload was released meanwhile, everything written is deleted.

  Infrastructure errors retry with backoff (3 attempts); the last failure rejects the upload as
  `processing_failed`.

- **`media.retentionTick`** (nightly, 03:53 UTC): deletes rejected and never-confirmed upload
  rows older than 7 days (and any objects they still own). Approved rows stay while their photo
  exists: they hold its photo key and count toward the limit.

## Tables owned (schema `media`)

`uploads`: one row per presigned upload, with its status (`pending → uploaded → processing →
in_review → approved | rejected`; `in_review` since Phase 7), the signed size (`max_bytes`) and the random `photo_key`.

## Object keys

| Prefix                                     | Contents                     | Access                                 |
| ------------------------------------------ | ---------------------------- | -------------------------------------- |
| `uploads/raw/{uploadId}`                   | The file as uploaded         | Private; R2 lifecycle deletes at 1 day |
| `uploads/processed/{uploadId}_{size}.webp` | Variants awaiting moderation | Private; same lifecycle                |
| `review/{uploadId}_{size}.webp`            | Variants held for review     | Private; kept until the decision       |
| `photos/{photoKey}/{photoId}_{size}.webp`  | Approved variants            | Public through the CDN                 |

`photoKey` is 16 random bytes (base64url) per photo, so a URL never contains an internal user
id and cannot be linked to the account or to the user's other photos.

## Browser uploads (CORS)

Since ADR 0146 the apps send images to the API, so no bucket needs a CORS rule. The rule below
(`uploadCorsRule` in `adapters/storage/s3.js`) stays applied locally only for older app builds
that still PUT to a presigned URL:

| Field          | Value                                                                    |
| -------------- | ------------------------------------------------------------------------ |
| AllowedOrigins | the web origins only (`CORS_ORIGINS`; locally the Vite dev/preview ones) |
| AllowedMethods | `PUT`                                                                    |
| AllowedHeaders | `content-type` (the browser sets `content-length`)                       |
| MaxAgeSeconds  | 3600                                                                     |

- **Locally:** `pnpm storage:init` applies the rule to SeaweedFS. Without a rule SeaweedFS
  allows every origin. With the rule, other origins and methods are refused (tested in
  `photos.integration.test.js`).
- **Production (R2, Phase 15):** apply the same rule by hand in the Cloudflare dashboard (R2 →
  bucket → Settings → CORS policy), or with any S3 client's `PutBucketCors`:

  ```json
  [
    {
      "AllowedOrigins": ["https://app.vouch.example"],
      "AllowedMethods": ["PUT"],
      "AllowedHeaders": ["content-type"],
      "MaxAgeSeconds": 3600
    }
  ]
  ```

  Reads need no rule (photos load as plain images from the CDN). Mobile apps are not browsers
  and need none.

## Settings (env, defaults)

`PHOTOS_MAX` 6, `UPLOAD_MAX_BYTES` 10 MB, `UPLOAD_URL_TTL_SECONDS` 600,
`IMAGE_WORKER_CONCURRENCY` 1, `IMAGE_WEBP_QUALITY` 80, `IMAGE_MAX_PIXELS` 50,000,000.

## Rules

- **Limit:** pending (unexpired), uploaded, processing and approved uploads count toward
  `PHOTOS_MAX`; rejected ones do not. Presigns are serialised per user with an advisory lock.

## Adapters

- `storage/s3.js`: `StorageProvider` on `@aws-sdk/client-s3` (R2 or SeaweedFS). Checksums only
  when required (a default checksum in a presigned URL breaks uploads), timeouts on every call.
- `image/sharp.js`: `ImageProcessor`. `content-check/pipeline.js`: `ContentCheck` through
  `safety.contentChecks` (Phase 7): the strictest verdict wins; no verdict throws.
- `pg/stores.js`, `http/routes.js`, `events/consumers.js`, `jobs/process-image.js`.

## Phase 20: private photo prefix

`private-photos/` holds the non-cover photos of Private profiles. It is **not** served by the CDN (check:
`node scripts/check-cdn-rules.js --cdn <url>` must see 403 for it, `backups/`, `id-cards/` and `uploads/`). The API
reaches it only through `signedPhotoUrl(key)` (presigned GET, `PROFILE_PRIVACY_SIGNED_URL_TTL_SECONDS`, 300 s
by default), `copyPhoto`, `photoExists`, `purgeCdn` and `readPhoto`. The profiles module decides who gets a
signed URL; media only signs.
