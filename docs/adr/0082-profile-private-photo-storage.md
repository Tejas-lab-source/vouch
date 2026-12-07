# ADR 0082: Private photo storage, signed URLs and mode switching (Phase 20)

Status: accepted — pending owner review (written under the Phase 20 single-run approval, 2026-12-07).

## Context

Phase 20 lets a person keep their profile private until a mutual match. The spec is in `docs/phases/PHASE-20.md`.

## Decision

**Prefix.** Hidden photos of private profiles live under `private-photos/{randomKey}/{photoId}_{size}.webp`, never under `photos/`. The CDN rule serves `photos/*` only (and `posts/`, `clubs/` as before), so `private-photos/` returns 403 through the CDN, like `backups/` and `verification/`. A production check (`scripts/check-cdn-rules.js` and the runbook) asserts this.

**Signed URLs.** A photo stored privately is served only through a presigned GET (`PROFILE_PRIVACY_SIGNED_URL_TTL_SECONDS`, default 600), generated per request for authorised viewers only: the owner, the active match, and staff. URLs are never cached: the card cache stores keys and locations, and URLs are made when a response is built. The signer is local (no network call).

**Switching.** Public to private: the owner's non-cover photos are _desired private_ at once (the read path treats them as hidden immediately, whatever the job state). A background job (`profiles.photoVisibility`, BullMQ, outbox-triggered by `profile.privacy_changed.v1`) copies each object to a new random key under `private-photos/`, updates the row (keys, `location = 'private'`), deletes the old public object, and asks Cloudflare to purge the old URLs. It is idempotent per photo (state is the row's `location` versus its desired location) and retries with backoff; a dead letter raises an alert. Private to public reverses it. The cover stays public always.

**New photos.** A photo uploaded and approved while the profile is private is published directly to the private prefix by the same job (it is `desired private` from the start and treated as hidden until moved).

**Consistency.** A nightly job lists `photos/` objects whose photo row says `desired private` and alerts if any exists (the gauge `vouch_profile_privacy_public_hidden_photos`), and the move job's lag is a gauge too.

## Consequences

See `docs/phases/PHASE-20.md` and the completion report for assumptions and residual risks.

## As built (Phase 20 completion)

The move job (`profiles.photoVisibility`), `privacyTick` and `privacyNightly`, signed URLs (`media.signedPhotoUrl`, default 600 s), keys derived by `sha256(oldKey>target)` and `scripts/check-cdn-rules.js` are as designed. Hidden-photo counting uses `target_location`, so a photo is hidden from the moment the owner chooses Private, before its bytes move.
