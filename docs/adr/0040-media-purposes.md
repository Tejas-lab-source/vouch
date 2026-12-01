# 0040 — Media purposes: post images, club logos and club proofs

- Status: Accepted (owner, Phase 15B Start Plan and approval of 2026-11-30)
- Phase: 15B, Stage 0

## Context

Media was built for profile photos. Every approved upload became a profile photo through
`photo.approved.v1`, and the 6-photo limit counted every upload. The club feed needs post
images, club logos and a private proof document. All must use the same pipeline and moderation,
without touching profiles.

## Decision

- **Column:** `media.uploads.purpose` is one of `profile_photo` (the default), `post_image`,
  `club_logo` or `club_proof` (migration `20261201100000_media_upload_purpose`). Every existing
  row and every old client is `profile_photo`.
- **Creating uploads:**
  - The public `POST /v1/media/uploads` stays profile-only. Its new optional `purpose` field
    accepts only `profile_photo`.
  - The other purposes are created by the clubs module through `media.api.createUpload`, after
    it has checked club access. Media never depends on clubs.
- **Limits:** they count per purpose. Profile photos keep `PHOTOS_MAX` (6). Post images, logos
  and proofs have `MEDIA_LIMIT_POST_IMAGE` (24), `MEDIA_LIMIT_CLUB_LOGO` (2) and
  `MEDIA_LIMIT_CLUB_PROOF` (3) open uploads per user.
- **Keys:** published images keep the profile-photo rules: a random key per image, no user id,
  EXIF stripped, WebP 400 and 1080.
  - Profile photos: `photos/…`
  - Post images: `posts/…`
  - Club logos: `clubs/…`
  - The Phase 15 CDN rule must serve these three prefixes (added to the Phase 15 owner
    checklist).
- **Club proofs:** a proof is never processed or published.
  - Its raw object is private (`verification/club-proof/{id}`).
  - Confirming it emits no `photo.uploaded.v1`.
  - Clubs reads it once with `media.api.takeProof` (the row and object are then deleted) and
    stores it sealed with the PII key.
- **Moderation:** the same `safety.contentChecks` rules for every purpose, with an optional
  `purpose` field (the `kind` enum is unchanged). A photo with no face is fine; a face estimated
  under 18 goes to review.
- **No biometrics on post images:** they are never face-indexed or searched.
- **Events:** `photo.uploaded/approved/rejected.v1` carry an optional `purpose`. It is absent
  for profile photos, so old payloads are unchanged. Profiles acts only on profile photos.
- **Deletion:** account deletion erases the user's profile photos and proofs. Post images and
  logos belong to a club, so the clubs module releases them on its own schedule (with the post
  or the logo).

## Consequences

- Old clients and every existing test are unchanged; `contracts:diff` shows additive changes
  only.
- Tests: `phase15b/media-purpose.integration.test.js` covers:
  - the public route stays profile-only
  - a post image goes under `posts/` with no user id, is not on the profile and is not counted
  - a logo goes under `clubs/`, with its own limit
  - a proof is private, read once
  - deletion leaves club images
