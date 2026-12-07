# ADR 0084: Card cache variants and invalidation (Phase 20)

Status: accepted — pending owner review (written under the Phase 20 single-run approval, 2026-12-07).

## Context

Phase 20 lets a person keep their profile private until a mutual match. The spec is in `docs/phases/PHASE-20.md`.

## Decision

The Redis entry per person (`profiles:card:v2:{userId}`) holds `{ mode, full, preview }`, both variants built together, with photo _keys and locations_ instead of URLs. Access is decided per request by `profileViewFor`; the variant is picked, URLs are made (public CDN URL, or a signed URL for a privately stored photo to a `full` viewer), and the `profiles.cardFields` pipeline runs on the picked variant (the prompts step runs on `full`, and on `preview` only when prompts are chosen visible). Nothing viewer-specific is ever cached.

Invalidation (as built): the cache entry is `{mode, full, preview, cover}` and is **not viewer-specific**. Which variant a viewer gets is decided per request by `profileViewFor`/`viewsFor` (one statement over `matching.active_matches_v`, the block and ban views and the profile row), so `match.created`, `match.unmatched`, block, ban and the viewer's own state need **no** cache invalidation: they take effect on the next read. The entry is deleted after commit on: mode change, visible-field change, cover change, photo add, remove, reorder, approve, reject, disable, a finished move, and account deletion. Photos in the cached full card are `sign:`+key markers, resolved to presigned URLs at response time, so no signed URL is ever cached. Preview-card reasons are filtered at serve time to generic kinds (ADR 0085). The `profile.privacy_changed.v1` event is consumed by profiles (storage job) and notifications (the `cover_missing` push, which carries no photo or field data).

## Consequences

See `docs/phases/PHASE-20.md` and the completion report for assumptions and residual risks.
