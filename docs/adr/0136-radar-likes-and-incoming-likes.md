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

## Implementation note (29D)

- "Latest search" is the set of people (not already matched) the person's last search or
  nearby list showed, kept in Redis (`radar:shown:`, internal ids only) for the presence TTL and
  replaced by every search; an empty or hidden result clears it. A swipe for anyone else, or for
  an answered like, is dropped with `{ matched: false, matchId: null }` and writes nothing.
- The answer follows the deck's: `matched` is true with the id when the like makes a match, and
  also when the pair is already matched (nothing new is revealed); a blocked pair gets the plain
  no-match answer. Answering a like does not need Radar on.
- A Radar pass is written at once (not buffered like deck passes), so the person is gone from
  the next search; the first answer for a pair wins (a pass then a like changes nothing).
- Incoming Likes apply eligibility at read time (blocks both ways, active account, Radar
  restriction, the discovery rules and the card read check), so a page can hold fewer items than
  `limit`. The cursor is sealed (AES-256-GCM, key derived from `RADAR_ANGLE_SECRET`, bound to the
  viewer), so it carries no readable time or id.
- Push (29E): matching emits `radar.like_received.v1` in the like transaction only when a Radar
  like from `POST /v1/radar/swipes` was stored for the first time and made no match; waves never
  emit it (the one-sided wave stays silent, as its tests require). Notifications queues
  `radar.like` with dedupe key `radar-like:<liker>:<target>` (one per pair, ever, while the
  delivery log keeps it), the likes preference (`pushLikesDigest`, on by default) and quiet hours.
  A like that makes a match gets the existing `match.radar` push only.
- Retention: `matching.purgePasses` jobs carry `radarOlderThan` (180 days); a job queued before
  this change has none and keeps Radar passes.

## Implementation note (29F)

- Start Searching shows one card at a time (band and "Active now/recently" only), Pass and Like,
  then Report and Block. A match shows "It is a match" with Open chat. Search results live only
  in the screen's mutation state, never in the query cache.
- Incoming Likes sit at the top of Matches ("Liked you on Radar"), with no time or place; on the
  web they are a lazy `matches.sections` slot of the Radar feature, so they load only while
  `radar.v1` is on. A `radar.like` push opens Matches at this list on mobile.
- The Phase 18 ring/list/wave screens were removed from the clients. The wave endpoints stay for
  older app versions.

## Implementation note (29G)

- The web e2e found two client defects, both fixed in 29G: liking back the last person in
  Incoming Likes emptied the list, and the widget returned early and dropped its own "It is a
  match" dialog; and the app-wide match moment (opened by the `match.new` socket event) opened
  on top of Radar's dialog, so one match showed two dialogs.
- A Radar match now opens the app's one match moment (`useShowMatch`, the same one the deck
  uses). It shows each match once by `matchId`, whether it came from the swipe answer or the
  socket. The Radar-only `RadarMatchModal` (web) and `RadarMatchSheet` (mobile) and the
  `radar.match.*` strings were removed.
- A restricted account is told so as soon as it opens Radar, even with Radar off: the campus map
  refuses restricted accounts, and that answer now counts like a refused search.
