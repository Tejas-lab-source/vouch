# ADR 0126: Feed card anatomy and shared components

Status: accepted — owner approved (Phase 25 request, 2026-12-12).

## Decision

- Every card: header (logo or icon, name, time, follow button, ⋯ menu) → media → icon action row
  → caption (2 lines + "more") → muted footer. No outer card boxes in the centre column; hairline
  dividers between cards.
- New shared components in `@vouch/ui-web` and `@vouch/ui-native`: Tabs, StoryRing, StoriesRow,
  StoryViewer (web), Carousel, ActionBar, DateBadge, GradientTextCard, AvatarDot stack (dots, never
  faces), NewPostsPill, InfiniteScrollSentinel (web), Sheet (web; native already has one). New
  icons: Bookmark, Share2, MoreHorizontal, Heart.
- Double-tap (F4): club post → like; club event → interested; events-module event → open the join
  sheet; gossip → ☕ reaction. A burst animation (none under reduced motion) and a visible button for
  every gesture.
- Gossip uses a gradient text card whose tint is picked from the post id (deterministic), the
  per-post nickname as a chip, "☕ Campus Tea" in the header; no avatar.
- Links always show their domain (ShownLink). The e2e semantics stay: `role=article`,
  `aria-labelledby="post-{id}"`, "More actions for this post", "Report post" → "Report this post".

## As built (Phase 25, 2026-12-12)

As decided. Web kit `packages/ui-web/src/feed.jsx` + `feed.css`; native kit `packages/ui-native/src/feed.jsx`; cards in `apps/web/src/widgets/club-post/FeedCards.jsx` and `apps/mobile/src/widgets/club-post/FeedCards.jsx` (one widget slice, so the FSD rules hold). The e2e semantics are kept (`role=article` labelled by `post-{id}`, "More actions for this post", "Report post" → "Report this post", the club link, the Feed nav link). Accessibility fixes found by axe while building: the story ring's visible label is its name (", new" is visually hidden), the follow button reads "Following {club}" (pressed) instead of "Unfollow", and the date badge is `role=img`.
