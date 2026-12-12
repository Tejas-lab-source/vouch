# Phase 25 — Feed redesign (Instagram-style), flag off

Added by the owner on 2026-12-12 and built in one continuous run under that request's approval
(decisions F1–F12 approved, plan and ADRs approved). Part A of the roadmap applies otherwise.

## Stages

0. Housekeeping: demo-data production guard and runbook; the server refuses hiding the official
   club; gossip reactions update every feed cache; one `.w-segmented`; design-system colours
   match the single night theme; roadmap, progress, this plan and ADRs 0122–0128.
1. Backend: club post likes, club follows, pending-profile checks (like, follow, interest),
   image width/height and dominant colour for new uploads, 1080 event cover, `audience` on
   event cards, `feed.v2` flag, demo clubs flagged.
2. Backend: unified feed `GET /v1/feed/v2` (mixing, tabs, composite cursor, per-viewer cache)
   and `GET /v1/feed/highlights` (stories, happening today, clubs to follow, trending tea).
3. Web: ui-web components (Tabs, StoryRing, StoriesRow, StoryViewer, Carousel, ActionBar,
   DateBadge, GradientTextCard, AvatarDot stack, NewPostsPill, InfiniteScrollSentinel, Sheet,
   icons) and the new feed (3/2/1 columns, sticky tabs, stories, rail, cards, double-tap,
   infinite scroll, new-posts pill, optimistic updates).
4. Mobile: the same tabs, stories, cards (gossip new on mobile), action bars, double-tap,
   pull-to-refresh, infinite scroll, pill, expo-image placeholders, F10 parity.
5. Performance (bundle, images, p95), docs (READMEs, design system, runbook
   `runbooks/feed.md`), completion report, PR "Phase 25: Feed redesign (flag off)".

## Flag (off by default and in render.yaml, render.free.yaml, .env.example)

| Flag      | Env default       | Gates                                                         |
| --------- | ----------------- | ------------------------------------------------------------- |
| `feed.v2` | `FEED_V2_ENABLED` | the new feed UI, `GET /v1/feed/v2`, `GET /v1/feed/highlights` |

Likes, follows and the pending checks ship without a flag (they are used by the new UI only,
and the server rules are safe to have on). The old `GET /v1/feed` and the old feed screens are
unchanged and keep working while `feed.v2` is off.

## Env

`FEED_V2_ENABLED` (false), `GOSSIP_FEED_RATIO` (4: at most one gossip card in four),
`FEED_V2_CANDIDATES` (300: club posts ranked per request), `CLUB_LIKES_PER_HOUR` (240).

## Out of scope

User photo posts (F3), new story or upload types (F1), changes to the old feed, ranking by
machine learning, showing who liked or followed anything.

## Assumptions (safer / more private choices)

- The contracts allow only `/v1/` paths, so the unified feed is `GET /v1/feed/v2` (a new
  endpoint, additive), not `/v2/feed`.
- Gossip inside For You is ordered newest first (deterministic paging, no duplicates); "trending"
  is used only for the Trending Tea rail and the Tea story.
- When the other sources run out, gossip is not used to fill the page: the ratio cap and the
  "at most 2 in a row" rule always hold, and the rest is in the Gossip tab.
- An `announcement` is a pinned update from the official club; other pins are club posts with
  `pinned: true`.
- "Today" and "This weekend" use India time (UTC+05:30), the only market.
- Events-module cards keep the host badge only; the host's name is not added to feed payloads.
- Demo clubs get a `demo` column (set by the demo script; backfilled for rows named
  "… (demo)" with the bio "Demo club."). Demo gossip cannot be told apart without breaking
  anonymity, so `demo:remove` must run on production before `feed.v2` is turned on.
- The 1080-px cover is added as `cover: {w400, w1080}` next to the existing `coverUrl`.
- Main had a `console.log` that printed every OTP code (commit `4e38212`). It failed lint (CI red)
  and put sign-in codes in the logs, so this branch removes it. The development email adapter
  still shows codes locally.
