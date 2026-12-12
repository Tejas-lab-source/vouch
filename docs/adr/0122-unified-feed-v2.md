# ADR 0122: Unified feed v2 and its mixing rules

Status: accepted — owner approved (Phase 25 request, 2026-12-12).

## Context

The old feed (`GET /v1/feed`, ADR 0045) returns pins, club events and updates in fixed sections,
with gossip and events-module events attached to the first page. The redesign (F8) needs one
ordered list with a single cursor, mixed on the server, and tabs.

## Decision

- New endpoint `GET /v1/feed/v2` (contracts allow only `/v1/` paths), gated by the `feed.v2` flag
  (`FEED_V2_ENABLED`, default false) on top of `club.feed`. `GET /v1/feed` is unchanged.
- Query `tab=for_you|events|clubs|gossip`, `cursor`, `limit` (1–50, default 20). Response
  `{items: FeedItem[], nextCursor}`; `FeedItem` is a union on `kind`:
  `club_post | club_event | event | gossip | announcement`. Every item has a stable `key`.
- **For You:** pins first, on the first page only (pinned official updates are `announcement`).
  Then a stream of club content ranked once per "as of" time fixed by the first page:
  - update score = boost × e^(−age/72 h); club-event score = boost × proximity, where proximity is
    1.0 for an event under way and falls linearly to 0.6 at 14 days, then decays to 0.3 and below;
    ended events are excluded;
  - boost = 1.5 for a club of my college, × 2 for a club I follow.
  - Events-module events (same eligibility as today, ADR 0110) use the same proximity score and
    are merged by score, at most `EVENTS_FEED_PER_PAGE` per page while club content remains.
  - Gossip (gossip.v1 on, not hidden, same eligibility as `GET /v1/gossip`) is interleaved newest
    first: one gossip card after every `GOSSIP_FEED_RATIO − 1` other cards (default ratio 4) and
    never more than 2 in a row; the counters carry across pages in the cursor. Gossip never fills
    a page on its own when the other sources run out.
- **Tabs:** `events` = club events and events-module events, soonest first; `clubs` = club content
  only (pins + ranked stream); `gossip` = the `GET /v1/gossip` list as items.
- **Paging:** the cursor holds the "as of" time, the last position in each source (score + id for
  club content, start + id for events, posted-at + id for gossip) and the gossip counters, in a
  compact url-safe string under 200 characters. Same input gives the same pages; an item is never
  repeated by the server. Clients also dedupe by `key`.
- **Cache:** the first page is cached per viewer for `FEED_CACHE_SECONDS` under the same per-viewer
  version key as the old feed; my own likes, follows, interest marks and mutes bump it.

## Alternatives considered

- Offset paging over a live ranking: repeats and skips items as scores change. Rejected.
- Trending order for gossip in For You: reaction counts change between pages. Kept for the
  Trending Tea rail only.

## Consequences

The clubs module composes gossip and events through their public APIs, as before. A follow made
between pages can move a club's posts across the page line; the client dedupes by key.
