# Runbook: the redesigned feed (Phase 25, `feed.v2`)

ADRs 0122–0128. The redesigned Feed (stories, tabs, mixed list, likes, follows) is behind the
flag `feed.v2` (env default `FEED_V2_ENABLED`, **off** by default and in `render.yaml`,
`render.free.yaml` and `.env.example`). It needs `club.feed` too. The classic feed
(`GET /v1/feed`) is unchanged and is what everyone sees while the flag is off.

## Before turning it on (owner)

1. **Remove the demo data from production.** Demo clubs, posts, events and gossip must never sit
   next to real content. Run it yourself, from a machine with the production `DATABASE_URL`:

   ```bash
   pnpm --filter @vouch/api demo:remove -- --i-know-this-is-production
   ```

   It prints how many rows it removed. `demo:add` refuses to run with `NODE_ENV=production`.
   Demo clubs (`clubs.clubs.demo = true`) are already left out of suggestions, trending tea and
   club stories, but their posts would still show in For You.

2. Check the Hindi strings (`packages/i18n/src/hi-feed.js`, marked NEEDS REVIEW).
3. Optional: run `load/k6/feed.js` against staging; the in-process check
   (`apps/api/test/modules/phase25/feed-v2-perf.integration.test.js`) gives p95 ≈ 47 ms with
   the cache off.
4. Turn it on for staff first with a rule, then for everyone: admin console → Flags →
   `feed.v2`, or `PUT /v1/admin/flags/feed.v2`. Flags are cached for 30 s.

## Kill switch

Turn `feed.v2` off (admin console or `PUT /v1/admin/flags/feed.v2` with `enabled: false`).
Within 30 s the clients fall back to the classic feed and `GET /v1/feed/v2` and
`GET /v1/feed/highlights` answer `403 FEATURE_DISABLED`. Likes, saves and follows stay in the
database and come back when the flag is on again. No data is lost.

Pause only the gossip cards: turn `gossip.v1` off (gossip disappears everywhere), or raise
`GOSSIP_FEED_RATIO` so tea is rarer.

## Cache behaviour

- `GET /v1/feed/v2` pages are cached **per viewer** in Redis for `FEED_CACHE_SECONDS` (30 s),
  keyed by viewer, tab and cursor. Highlights use the same TTL.
- A like, save, follow, Interested or "Hide this club" by the viewer bumps that viewer's cache
  version, so their own actions show at once; a gossip reaction or report refreshes the gossip
  cards too (Phase 25 stage 0 fix). Other people's actions (a new like
  count) show within the TTL.
- A post that is hidden, removed or reported to auto-hide disappears from new pages at once
  (the query filters it) and from cached pages within the TTL.
- The clients poll the first page every 60 s for "New posts ↑"; that request also goes through
  the cache.
- Redis down: the feed is computed every time (slower, still correct).

## Mixing knobs (env, restart to apply)

| Variable               | Default | What it does                                                                                                         |
| ---------------------- | ------- | -------------------------------------------------------------------------------------------------------------------- |
| `FEED_V2_CANDIDATES`   | 300     | Club posts scored per request (newest first, before ranking).                                                        |
| `GOSSIP_FEED_RATIO`    | 4       | One gossip card after every `ratio − 1` other cards in For You (never two-plus in a row, never a page of tea alone). |
| `EVENTS_FEED_PER_PAGE` | 2       | Student events per page in For You while club content remains.                                                       |
| `FEED_MAX_PINS`        | 3       | Pinned posts, first page only.                                                                                       |
| `FEED_CACHE_SECONDS`   | 30      | Per-viewer cache TTL (0 turns it off).                                                                               |
| `CLUB_LIKES_PER_HOUR`  | 240     | Likes per person per hour (minimum 10); over it the API answers 429.                                                 |

Scores (ADR 0122): updates decay as e^(−age / 72 h); club events by how soon they start (1.0
under way, 0.6 at 14 days, then halving every 14 days); ×1.5 for the viewer's college, ×2 for
clubs they follow. Highlights ("Today on campus", "This weekend") use India time.

## Privacy checks (what to look for in an incident)

- No feed, highlight or story answer names a person: no author of gossip, no poster of a club
  post, no list of who liked or follows (counts only). The anonymity walker test covers
  `/v1/feed/v2`, `?tab=gossip` and `/v1/feed/highlights`.
- Event cards carry area and city only; the address is never in the feed.
- Links always show their domain. Feed routes add no personal data to logs.

## Pending profiles

People whose profile is still pending (Phase 24) can read, save, hide and report. Like, react,
follow, Interested and join answer `409 PROFILE_INCOMPLETE`; the clients show "Complete your
profile to …".
