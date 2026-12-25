# ADR 0136: Radar 2.0 — Like/Pass and Incoming Likes

Status: accepted — owner approved (Phase 29 Start Plan, D1a, D2a, D7a, 2026-12-25).
Supersedes the silent-wave parts of ADR 0066.

## Decision

- **Like and Pass on search results** (`POST /v1/radar/swipes`, body `{ targetId, direction,
swipeId }`) reuse `matching.swipes` (`source = 'radar'`) and the matching transaction (pair
  lock, block re-check, one match). A swipe counts only if the target is in the swiper's
  latest search result; otherwise nothing is written. The answer is `{ matched }`, true only
  when a match was created (which the person sees in Matches anyway).
- **Incoming Likes (D1a): Radar likes only.** `GET /v1/me/radar/likes` lists, newest first and
  paged, people whose Radar like you have not answered, who are still eligible for you (read
  check, blocks both ways, bans, restrictions, visibility). No time, place or band is shown.
  Like back creates the match; Pass answers it. Deck likes stay count-only (Phase 12).
- **Push (D2a):** template `radar.like`, text "Someone liked you on Vouch" (no name, place or
  distance), at most one per liker and target (dedupe key), through the notifications outbox
  with preferences and quiet hours; `match.radar` stays for matches.
- **Passes kept 180 days (D7a)** for `source = 'radar'` (the nightly purge keeps deck passes for
  30 days), and erased with the account.
- **Waves:** `POST /v1/radar/waves` stays as a Like for older clients until they are gone.
