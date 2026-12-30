# ADR 0146: Verification and profile images go through the API; a private bucket

Status: accepted — urgent fix (owner, 2026-12-30: "Urgent fix, one PR: the face sign-up photo step
fails in production with 'Something went wrong'… Stop sending verification images from the browser
straight to storage."). Outside the phase plan; Phase 32 stays at "Report sent".

## Context

The face sign-up reference photo failed in production with the generic error, and nothing was
written under `verification/`. Production stores files in Supabase Storage through its S3 endpoint,
in one public bucket. The browser sent verification images (reference photo, student ID) and
profile photos straight to storage with a presigned PUT, which depends on three settings outside
the code agreeing: the storage CORS rule, the web CSP `connect-src` host and the S3 endpoint host.
The reference photo was sent unshrunk (a phone photo over 10 MB, or a HEIC photo, was refused),
and every refusal in that step showed `common.error`. The plain image also sat, for a moment, in a
public bucket before the API sealed it, and Path 1 ID images were never sealed.

## Decision

1. **Through the API.** The apps send each image over the signed-in session:
   `PUT /v1/verification/uploads/{uploadId}` (reference photo, ID front/back, selfie) and
   `PUT /v1/media/uploads/{id}/content` (profile, post, club and event images). Raw bodies of
   `image/*` or `application/octet-stream`, at most `UPLOAD_MAX_BYTES` (10 MB) on these routes
   only; the JSON limit stays 64 KB. No storage host is needed in the CSP and no bucket CORS rule.
2. **Verification images are never stored plain.** The API checks the size and the real type
   (magic bytes; HEIC and AVIF refused by name), rotates, strips all metadata and re-encodes as a
   JPEG of at most 2048 px, in memory; encrypts it (`pii.seal`, the purpose's AAD); zeroes the
   plain buffers; and stores only `verification/….enc`. Nothing plain goes to storage, disk or
   logs. Path 1 ID images are now sealed too (`imagesSealed`).
3. **Memory on 512 MB.** At most 2 images are decoded at once per process and 8 wait; more get
   `TEMPORARILY_UNAVAILABLE` ("Too many photos…"). sharp's pixel limit stays. The apps shrink and
   rotate every photo first (long edge 2048, JPEG), so a typical body is well under 1 MB.
4. **Private bucket.** `R2_PRIVATE_BUCKET`: when set, every `verification/` write goes there;
   reads, signed reads and deletes find the object in whichever bucket holds it, so older objects
   stay readable. In production face sign-up is unavailable without it (block `private_bucket`,
   explained in Admin). `sync: false` in both Render blueprints.
5. **Clear errors.** `STORAGE_UNAVAILABLE` (503) is new; `FILE_TOO_LARGE`,
   `UNSUPPORTED_MEDIA_TYPE` (with `details.format`), `IMAGE_UNREADABLE` (client), missing-step and
   busy errors each have their own message (en + hi). The server logs the code, never the image,
   key or member.
6. **Compatibility.** `createUpload` still returns its presigned `url` and the verification target
   keeps `url`/`method`/`headers` (now the API route), so older app builds keep working; additive
   contracts only.

## Consequences

- Image bytes now pass through the API process (bounded as above). Bandwidth on Render rises by
  the size of the prepared images, which is small after the client shrinks them.
- Profile photos no longer depend on storage CORS or the CSP host either.
- The owner must create a private bucket and set `R2_PRIVATE_BUCKET` before face sign-up opens in
  production.
