# ADR 0081: The cover photo rule (Phase 20)

Status: accepted — pending owner review (written under the Phase 20 single-run approval, 2026-12-07).

## Context

Phase 20 lets a person keep their profile private until a mutual match. The spec is in `docs/phases/PHASE-20.md`.

## Decision

**Rule.** A private profile's cover photo must be (a) an approved photo (it passed photo moderation) and (b) a photo of the account's own verified face: it matches the account's face template in the safety face collection (`searchFace`, the same provider and threshold as the face check). Eligibility is stored per photo (`face_match`, `face_checked_at`), computed lazily when the owner opens the privacy settings or chooses the cover, and cleared when the photo changes.

**Why lazy, why fail closed.** Checking every approved photo at upload would send every profile photo to the face provider, which an earlier owner decision avoided (photos are not compared with a face automatically). Phase 20 compares only when a person chooses private mode, only to decide eligibility, and stores only a boolean. A provider error, a missing template or no match all mean "not eligible"; the owner sees the reason.

**No eligible photo.** Private mode is unavailable: the API refuses `mode: private` with `PROFILE_PRIVACY_NO_COVER` and the settings screen explains how to fix it (finish the face check; upload a clear photo of your face).

**Later change.** If the cover is removed, rejected or disabled, the next eligible photo (lowest position) becomes the cover automatically. If none exists the profile is hidden from discovery and radar (a hide reason `no_cover`), and the owner gets a notification to fix it. Gaining an eligible photo lifts the reason.

## Consequences

See `docs/phases/PHASE-20.md` and the completion report for assumptions and residual risks.
