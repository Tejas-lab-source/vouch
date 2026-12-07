# ADR 0083: One access function for every surface (Phase 20)

Status: accepted — pending owner review (written under the Phase 20 single-run approval, 2026-12-07).

## Context

Phase 20 lets a person keep their profile private until a mutual match. The spec is in `docs/phases/PHASE-20.md`.

## Decision

`profileViewFor(viewerId, targetId)` returns `full`, `preview` or `none`; `profileViewsFor(viewerId, targetIds)` does a batch in one statement. Rules, in order: the viewer is the target: `full`; the target is not an active profile, is banned or in a block pair with the viewer: `none` (existing rules win); the target is `public`: `full`; the target is `private` (or has not chosen) and the pair is an active match (`matching.active_matches_v`): `full`; otherwise `preview`. Staff never use it: they call `getStaffCards`, which is full, audited by the caller as before.

**Surfaces.** Profiles' public API now has `getCardsFor(viewerId, ids)` (viewer-aware) and `getStaffCards(ids)` (full, staff only). The old `getCards` is removed so no caller can skip the decision. Every surface uses `getCardsFor`: the deck (`/v1/deck`), match list, chat headers and conversation list, radar nearby, the blocked list, and recommendation reasons. Admin, safety cases and lawful export use `getStaffCards`. A test greps the source tree and fails if `getStaffCards` appears outside an allow-list of staff files, or if `getCards(` returns.

**Reasons.** Phase 17 reasons are built from the _viewer-visible_ card of the candidate (the preview variant when the candidate is private and unmatched), so a reason can never name a hidden field. Hidden fields still feed ranking internally.

**Push and sockets.** Match and message pushes carry the other person's first name and (at most) the cover photo, the same as a preview card. Socket events carry ids only. A test scans payloads.

**Likes.** The likes surface is a count only (no who), so nothing to hide; the test asserts it stays a count.

**Club Feed and Gossip.** They expose no profile data (author cards are club or Vouch identities; Gossip is anonymous). A test walks their responses for profile photo keys and names.

## Consequences

See `docs/phases/PHASE-20.md` and the completion report for assumptions and residual risks.

## As built (Phase 20 completion)

Built as `viewsFor`/`profileViewFor` in the profiles module (`access.viewsFor` store: one statement over the profile row and the published views). The published view `profiles.visibility_v` is for other modules but is not needed by the surfaces, which all call `getCardsFor`. Bypass test: `test/modules/privacy/no-bypass.test.js`. Reasons on preview cards are filtered to generic kinds at serve time (ADR 0085).
