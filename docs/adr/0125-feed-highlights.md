# ADR 0125: Stories row and right rail from existing data

Status: accepted — owner approved (Phase 25 request, 2026-12-12).

## Decision

`GET /v1/feed/highlights` (flag `feed.v2`) → `{stories, happeningToday, clubsToFollow, trendingTea}`,
built only from data that exists (F1, F2); no new story or upload type.

- Stories, in order: "Today on campus" (club and events-module events starting or running today,
  India time), "This weekend" (the coming Saturday and Sunday), one story per club that posted in
  the last 24 h (followed clubs first, demo and muted clubs excluded), and "Tea of the day" (the
  top gossip post of the last 24 h at my college) only when gossip.v1 is on and I have not hidden
  gossip. Each story has an `id` and `latestAt` so clients can keep a local "seen" mark.
- `happeningToday`: up to 5 event items of today. `clubsToFollow`: up to 5 suggestions (ADR 0124).
  `trendingTea`: up to 3 gossip posts of the last 24 h ranked by reactors with time decay.
- Every item reuses the v2 item shapes, so the same privacy rules hold: no author on gossip, no
  poster on club posts, no address for events, blocks, audience and hide settings respected.
- Pending profiles see highlights (reading is allowed, ADR 0128).
- Cached per viewer like the first feed page.

## As built (Phase 25, 2026-12-12)

As decided: `GET /v1/feed/highlights` returns `stories` (today, this weekend in India time, clubs that posted in the last 24 h — followed first, demo never — and tea of the day when gossip is on and not hidden), `happeningToday`, `clubsToFollow` (with follower counts) and `trendingTea`. Seen state for stories is stored on the device only (web localStorage `vouch.feed.storiesSeen`, mobile secure prefs), newest 100.
