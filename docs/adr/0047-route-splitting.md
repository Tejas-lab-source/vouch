# 0047 — Route splitting, idle prefetch, the lazy realtime client and ImageGrid

- Status: Accepted (owner, Phase 15B approval of 2026-11-30, decision D5)
- Phase: 15B, Stage 0

## Context

The web app's first JavaScript was 181.6 KB gzipped of a 200 KB budget, with the club feed
still to come. Most of it was react-dom, the router, react-query and socket.io, not page code.
The owner asked for lazy routes, including chat, onboarding and the realtime client, but
opening Chats must never wait: prefetch on idle, and connect the socket then.

## Decision

- **Lazy pages** (`apps/web/src/app/lazy-pages.jsx`):
  - settings, safety centre, privacy, verify, face link, verify request, appeal, grievance,
    victim help, "this wasn't me", onboarding, the chat list, the conversation
  - in Stage 3, the feed and club pages
- **Idle prefetch:**
  - Right after the first render, when the browser is idle (`requestIdleCallback`, at most
    1.5 s), the app loads the chat list, conversation and onboarding chunks.
  - A page that is already loaded renders at once, without suspending.
- **The lazy realtime client** (`createLazyRealtime` in `@vouch/realtime`):
  - socket.io is a separate chunk, loaded and connected when idle after sign-in
  - messages sent before it is ready wait in order
  - a stop before it is ready wins
- **Privacy notice on sign-in:** the text loads only when the student opens it. The consent
  check uses the list of shipped versions (`@vouch/i18n/privacy-notice-versions`), which a test
  keeps in step with the texts.
- **ImageGrid** in ui-web and ui-native (Direction E):
  - one photo large (4:3), two side by side, three to six in a grid of three, "+n" on the last
    tile
  - lazy images in fixed-ratio boxes; every image has a text alternative
  - PhotoManager is unchanged

## Results

- **Bundle:** initial JS went from **181.6 KB to 157.0 KB gzipped** (Stage 0, before the feed).
- **Time to open Chats:** no regression (`docs/performance/phase-15b-chats.md`).
  - Median, local: 118 → 84 ms at once; 57 → 59 ms after idle; 119 → 120 ms for the
    conversation.
  - With 100 ms latency: 223 → 229, 206 → 205 and 203 → 212 ms, within the run-to-run
    spread.
- **Mobile:** unchanged. The native bundle ships inside the app, so opening a screen downloads
  nothing; the 200 KB budget is a web budget.
