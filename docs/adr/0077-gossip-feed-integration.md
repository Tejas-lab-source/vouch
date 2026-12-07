# ADR 0077: Gossip in the club feed (Phase 19)

Status: accepted — pending owner review (written under the Phase 19 single-run approval, 2026-12-06). **As built:** see the last section.

## Context

Approved Gossip posts should also appear in `GET /v1/feed`, but they must never drown out club events, never look official, and never reveal the author.

## Decision

- Both flags apply: `club.feed` **and** `gossip.v1` (evaluated like the other flags). With either off, the feed is unchanged.
- Only `live` posts of the viewer's own college that went live at least `GOSSIP_FEED_DELAY_MINUTES` (default 60) ago, are not hidden, not expired and not by a restricted or banned author, are eligible.
- A new, additive item shape in the feed response, `kind: 'gossip'`, labelled "☕ Gossip" with a distinct card style. The item has the same fields as a Gossip post (id, nickname, text, age, reaction counts, my reaction); no club, no author.
- **Cap:** at most `GOSSIP_FEED_PER_PAGE` (default 2) Gossip items per feed page and never more than one for every three club items, so events stay visible. They are placed after pins and the first club items, not at the top.
- **Ranking** favours the number of **unique reactors** over raw reaction counts, then recency. (A reaction is already unique per user and post; the score is `unique reactors`, damped by age.)
- Users can **hide Gossip from their feed** (`PUT /v1/me/gossip-settings`, `hideFromFeed`). Gossip hidden by a user is hidden only in the feed; the Gossip tab still works.
- The feed cache is per viewer (existing mechanism). Gossip items are fetched through Gossip's in-process API after the cache read, so a hide, a removal or an expiry takes effect within the Gossip cache time (`GOSSIP_FEED_CACHE_SECONDS`, default 30) and never waits for the club cache.

## Alternatives considered

- A separate feed endpoint only: users would not see Gossip next to events (the product goal).
- Putting Gossip items first: would push club events down.

## Consequences

- Clubs depends on Gossip's public API (one direction; Gossip does not depend on clubs).
- A feed test checks the label, the 1-hour delay, the per-page cap, the hide setting and both flags.

## As built

- The cap is `ceil(club items on the page / 3)`, never more than `GOSSIP_FEED_PER_PAGE` (default 2). When the page has no club items at all, up to `GOSSIP_FEED_PER_PAGE` Gossip items are shown. `GOSSIP_FEED_PER_PAGE=0` turns Gossip off in the feed.
- The Gossip items come from `feedItems` in Gossip's public API, ranked by unique reactors (then newest). `feedItems` keeps a small in-memory per-college cache for `GOSSIP_FEED_CACHE_SECONDS` (default 30); the viewer's own hide setting, blocks and reports are applied after the cache read, so they are never stale.
- The web feed places the first Gossip card after the second club post (or after all of them when there are fewer than two); the mobile feed keeps the club list as it was and the Gossip tab is the place to read Gossip on mobile.
- The card carries the "☕ Gossip" label and its own style (`w-gossip-card--feed`); it never shows an author, and its reaction bar works in place.
