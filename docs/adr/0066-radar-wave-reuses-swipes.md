# ADR 0066: A Radar wave is a like, with `source = 'radar'` (Phase 18)

Status: accepted (owner, 2026-12-06, "Approved: start Phase 18" with the changes listed under "Owner changes").

## Context

A mutual wave must create an ordinary match, through the existing path (`match.created.v1`, then chat). The like path today requires that the target was served in the viewer's deck (`discovery.wasServed`); a Radar card was never in a deck.

## Decision

- **Reuse swipes.** A wave is a row in `matching.swipes` with `direction = 1` and a new column `source text NOT NULL DEFAULT 'deck' CHECK (source IN ('deck', 'radar'))` (expand-only; a constant default is a metadata change, and the 16 partitions inherit it). No new table, no second match path, no second place where the pair lock, the block re-check and idempotency live.
- **A new in-process method on the matching API, `waveLike({ swiperId, targetId })`.** It runs the same transaction as `like` (insert with `source = 'radar'`, pair lock, block re-check under the lock, look for the like back, create the match once, emit `swipe.recorded.v1` and `match.created.v1`, both with `source: 'radar'`). The only difference is that the "was served" check is replaced by the caller's: the radar module has just verified that the target is in the viewer's current nearby result (the same read check, preferences, visibility and sessions as `nearby`). The method is not an HTTP route and is callable only by modules that declare `dependsOn: ['matching']`; matching never depends on radar (no cycle).
- **Contracts, additive (Stage 4):** `swipe.recorded.v1` and `match.created.v1` gain an optional `source`; the push template `match.radar` is new; `POST /v1/radar/waves` (body `{ targetId }`) is the only new HTTP route.
- **The wave endpoint is not an oracle.** It always answers `200 { "ok": true }`, with no `matched` flag, whatever the target is: eligible, not on Radar, hidden, `matches_only` and not matched, blocked, unknown, already waved at, or already matched. The same work runs on every path (the full nearby computation, then the limits, then at most one write), so the status, the body and the timing class are the same. A wave counts only if the target is in the waver's current nearby result with no match yet; everything else is dropped silently. Because the idempotency key is the target, a repeat returns the first answer without running.
- **Limits are silent too.** Every attempt counts against `RADAR_WAVES_PER_HOUR` (20) and `RADAR_WAVES_PER_DAY` (30); beyond either, the wave is dropped and the answer is unchanged. A person can be waved at once per waver per week (a Redis `SET NX` for 7 days, taken only when a wave counts). The nearby rate limit applies to waves as well (`RATE_LIMITED`; it concerns only the caller, not the target).
- **One-sided waves are silent.** No push, no "someone waved" list, and the target's like count, daily digest and `like_backlog_v` do not include radar likes (`source = 'deck'` only). A wave-like is visible only as a row in `matching.swipes` and in `matching.likes_in_v`. A mutual wave is an ordinary match: `match.created.v1` opens the chat and the first liker gets the push **"You matched on Radar"** (template `match.radar`, no place, distance or "near" wording). The waver learns of a match from the match, never from the wave answer.
- **Recommendations are not wired.** The discovery consumers (taste counters, interaction log) **ignore** a like with `source = 'radar'` in this phase. The source is stored, so a later phase can include or backfill it. This keeps "don't wire into recs" a code rule, not a promise.
- **Blocked pairs reveal nothing:** same as a deck swipe, a blocked pair answers exactly like "no match" (and a wave to one is dropped before it is written).
- **Who is on your Radar after swiping (owner decision, Stage 3b):** a person is excluded if you swiped on them in either direction, or if they passed you. A person who only **liked or waved at you** stays visible, so waving back matches at once. A matched person is shown as matched ("Matched · Open chat", ADR 0067).
- **A person who liked you in the deck and whom you wave at matches immediately** (the like back is found under the pair lock).
- **Timing of passes.** A pass is buffered (about 5 seconds before it is written), so a person you just passed can stay on your Radar for a few seconds. And a matched pair's visibility preferences still apply (`matches_only` and `all_students` are both honoured; a match does not override someone who chose `nobody`).

## Consequences

- Someone you already swiped on in the deck (pass or like) and who is not a match never appears on your Radar; someone who passed you never does either.
- Tests (`test/modules/radar/wave.integration.test.js`): identical answers for every kind of target; a one-sided wave is silent; a mutual wave matches, with the push text checked; a wave at a person who liked you in the deck matches; limits (day cap through HTTP, hour/day budgets and the weekly guard in the live store); the radar rows carry `source = 'radar'`. The discovery interaction log has no row for a wave.

## As built (Stage 6)

Status: accepted; where the built code differs from the text above.

- **As decided and built:** `matching.waveLike` (a like with `source = 'radar'`), the non-oracle `POST /v1/radar/waves` (always `200 { "ok": true }`, the same work on every path), silent one-sided waves, hourly (20) and daily (30) budgets, one wave per person per 7 days, `source` on `swipe.recorded.v1` and `match.created.v1`.
- **Push on a Radar match goes to the first liker only** (owner decision, Stage 4). The second person, who waved last, sees the match on screen at once. The template `match.radar` reads "You matched on Radar" and says nothing about a place.
- **A deck like-back can match a radar wave** (owner decision, Stage 4): if A waved at B on Radar and B later likes A in the deck, it is an ordinary match.
- **Discovery ignores radar likes** in the interaction log and taste counters (`source = 'radar'`), so the recommendations are unchanged by Radar.
- **Tests:** `wave.integration.test.js`, plus `invariants.integration.test.js` (a wave at a person in view, not on Radar, `matches_only`, blocked and unknown give one identical answer, and only the person in view leaves a row).
