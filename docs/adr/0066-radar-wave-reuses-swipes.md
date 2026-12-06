# ADR 0066: A Radar wave is a like, with `source = 'radar'` (Phase 18)

Status: proposed (Phase 18 Start Plan).

## Context

A mutual wave must create an ordinary match, through the existing path (`match.created.v1`, then chat). The like path today requires that the target was served in the viewer's deck (`discovery.wasServed`); a Radar card was never in a deck.

## Decision

- **Reuse swipes.** A wave is a row in `matching.swipes` with `direction = 1` and a new column `source text NOT NULL DEFAULT 'deck' CHECK (source IN ('deck', 'radar'))` (expand-only; a constant default is a metadata change, and the 16 partitions inherit it). No new table, no second match path, no second place where the pair lock, the block re-check and idempotency live.
- **A new in-process method on the matching API, `waveLike({ swiperId, targetId, source: 'radar' })`.** It runs the same transaction as `like` (insert, pair lock, block re-check under the lock, look for the like back, create the match once, emit `swipe.recorded.v1` and `match.created.v1`). The only difference is the "was served" check is replaced by the caller's: the radar module has just verified that the target is currently eligible for this viewer (the same read check, preferences, visibility and sessions as `nearby`). The method is not an HTTP route and is callable only by modules that declare `dependsOn: ['matching']`; matching never depends on radar (no cycle).
- **Contracts, additive:** `swipe.recorded.v1` gains an optional `source`. `POST /v1/radar/wave/{userId}` is the only new HTTP route; it is idempotent on the pair (a second wave returns the first answer) and rate limited (`RADAR_WAVES_PER_HOUR`, 20).
- **Recommendations are not wired.** The discovery consumers (taste counters, interaction log) **ignore** a like with `source = 'radar'` in this phase. The source is stored, so a later phase can include or backfill it. This keeps "don't wire into recs" a code rule, not a promise.
- **Blocked pairs reveal nothing:** same as a deck swipe, a blocked pair answers exactly like "no match".
- **A waved person leaves your Radar** (the swipe is now in `matching.seen_v`, and the read check excludes seen people). If they wave back, you match.

## Consequences

- Someone you already swiped on in the deck (pass or like) never appears on your Radar (ADR 0067 question 2).
- Tests: wave → match via the normal path, idempotent repeat, blocked pair indistinguishable, the deck's `NOT_SERVED` rule unchanged, recs consumers ignore `radar`.
