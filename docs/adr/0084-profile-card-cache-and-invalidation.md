# ADR 0084: Card cache variants and invalidation (Phase 20)

Status: accepted — pending owner review (written under the Phase 20 single-run approval, 2026-12-07).

## Context

Phase 20 lets a person keep their profile private until a mutual match. The spec is in `docs/phases/PHASE-20.md`.

## Decision

The Redis entry per person (`profiles:card:v2:{userId}`) holds `{ mode, full, preview }`, both variants built together, with photo _keys and locations_ instead of URLs. Access is decided per request by `profileViewFor`; the variant is picked, URLs are made (public CDN URL, or a signed URL for a privately stored photo to a `full` viewer), and the `profiles.cardFields` pipeline runs on the picked variant (the prompts step runs on `full`, and on `preview` only when prompts are chosen visible). Nothing viewer-specific is ever cached.

Invalidation (delete the key, immediately, in the same transaction's after-commit hook): mode change, visible-field change, cover change, photo add, remove, reorder, approve, reject, disable; `match.created.v1` and `match.unmatched.v1` do not change the cached entry (it holds no match data) but they bump a short per-pair marker so any viewer-side cache of full variants is cleared; block, ban and deletion remove the entry and are also enforced by the access function itself. The `profile.privacy_changed.v1` event is consumed by profiles (storage job), discovery (refresh candidate view; no hidden data in it) and radar (card refresh).

## Consequences

See `docs/phases/PHASE-20.md` and the completion report for assumptions and residual risks.
