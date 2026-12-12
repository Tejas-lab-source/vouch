# Phase 25 hand-off

Branch: `claude/phase-25-feed-redesign` (from origin/main `4e38212`). Never force-push, do not merge.

Resume with: "continue Phase 25 from PHASE-25-HANDOFF.md". The owner's full request is in the
session; the plan is `docs/phases/PHASE-25.md` and ADRs 0122–0128.

## Done

- Stage 0: demo-data production guard (+ test), official club cannot be hidden (+ test), gossip
  reaction/report refresh every feed cache (+ test), single `.w-segmented`, design-system colours,
  roadmap/progress rows, plan, ADRs 0122–0128.

- Stage 1 backend: likes, saves, follows (+ mute↔follow), pending-profile checks
  (PROFILE_INCOMPLETE 409), image width/height/colour (sharp `describe`), event cover 1080 + meta,
  `audience` on event cards, `feed.v2` flag + env knobs, `clubs.demo` column, migrations, grants.
- Stage 2 backend: `GET /v1/feed/v2` (tabs for_you/events/clubs/gossip, composite cursor,
  per-viewer cache) in `clubs/application/feed-v2.js`, pure rules in `clubs/domain/feed-mix.js`;
  `GET /v1/feed/highlights`. Tests: `test/modules/phase25/feed-mix.test.js` (16 unit) and
  `feed-v2.integration.test.js` (10), events feed v2 address test, gossip anonymity walker covers
  the new endpoints.

- Stage 3 web: ui-web feed kit (`packages/ui-web/src/feed.jsx` + `feed.css`: Tabs, StoryRing,
  StoriesRow, StoryViewer, Carousel, GradientTextCard, DateBadge, AvatarDotStack, ActionBar,
  Burst/useDoubleTap, NewPostsPill, InfiniteScrollSentinel, Sheet); features-core hooks
  (`clubs/feed-v2.js`); i18n `newFeed.*` pack (`@vouch/i18n/feed`, Hindi marked for review);
  `apps/web/src/pages/feed/FeedV2Page.jsx` (lazy, behind feed.v2), `StoryOverlay.jsx` (lazy),
  cards in `widgets/club-post/FeedCards.jsx`; follow + follower count on the club page.
  Tests: ui-web `feed.test.jsx`, features-core `feed-v2.test.jsx`, web `feed-v2.test.jsx`,
  Playwright `e2e/feed-v2.spec.js` (seeds the demo data, flips feed.v2 + onboarding.v2 for the
  run, removes the demo rows after).
- Stage 4 mobile: ui-native feed kit (`packages/ui-native/src/feed.jsx`), `FeedV2Screen.jsx`
  (FlatList, pull to refresh, stories modal, event sheet with EventDetail), cards with expo-image
  in `widgets/club-post/FeedCards.jsx`; `Button` gains `selected`/`locked`. Test:
  `apps/mobile/test/feed-v2.test.jsx`.

## Remaining checklist

- [x] Stage 1 backend
- [x] Stage 2 backend
- [x] Stage 3 web components + feed v2 UI (e2e `feed-v2.spec.js` passing locally)
- [x] Stage 4 mobile
- [x] Stage 5 perf (p95 46.9 ms), docs, runbook, report; PR opened, CI watched to green

## Failing tests

None known.
