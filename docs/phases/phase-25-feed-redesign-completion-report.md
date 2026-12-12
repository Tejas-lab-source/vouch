# Phase 25 — Feed redesign (Instagram-style): completion report

Status: **Report sent**. The flag `feed.v2` is off by default and off in `render.yaml`,
`render.free.yaml` and `.env.example`. The pull request "Phase 25: Feed redesign (flag off)" is
open and not merged.

Plan: `docs/phases/PHASE-25.md`. Decisions: ADRs 0122–0128 (each has an "As built" section).
Owner decisions F1–F12 were approved in the run request. Runbook: `docs/runbooks/feed.md`.

## What changed

| Area                                                         | Summary                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Backend: likes, saves, follows** (F6, F7, ADRs 0123, 0124) | `POST/DELETE /v1/feed/posts/{id}/like` and `/save`, `POST/DELETE /v1/clubs/{id}/follow`, `GET /v1/me/followed-clubs`. Counts only, never who. Likes are rate-limited (`CLUB_LIKES_PER_HOUR`). Hiding a club removes the follow; an official club cannot be hidden. Followed clubs rank ×2. All three are in the export and erased with the account.                                                                                                                                                                                                                                                                                                                                        |
| **Backend: feed v2** (F8, ADR 0122)                          | `GET /v1/feed/v2` (tabs For You / Events / Clubs / Gossip). Server-side mixing of club posts, student events and gossip with one composite cursor. Per-viewer cache. The old `/v1/feed` is unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Backend: highlights** (F1, F2, ADR 0125)                   | `GET /v1/feed/highlights`: stories (today, this weekend in IST, clubs that posted in the last 24 h with followed first, tea of the day), happening today, clubs to follow, trending tea. Demo clubs are left out.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Backend: pending profiles** (F10, ADR 0128)                | Like, follow and Interested answer `409 PROFILE_INCOMPLETE`. Gossip reactions and event joins were already refused. Read, save, hide and report stay open.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Backend: images** (ADR 0127)                               | New uploads carry width, height and dominant colour. Event covers gain a 1080 variant.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Web** (F4, F5, F9)                                         | Three, two or one columns, by the feed area's width (container queries, so the app's own navigation never pushes the right rail off screen; a 1280 px window shows two). Stories row with gradient rings (seen state on the device) and a full-screen lazy story viewer. Sticky accessible tablist. Infinite scroll with a button fallback, "New posts ↑" (60 s), pull to refresh, optimistic updates with rollback. Double-tap with burst on every card type, each with a button alternative. The student-event sheet opens the existing EventDetail join flow with no id in the URL. Follow and follower count on the club page. The repeated "College · Only for College" line is gone. |
| **Mobile** (F12)                                             | Feed v2 screen on FlatList with expo-image, gossip cards, a stories modal, an event sheet and pending hints. ui-native feed kit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Shared**                                                   | `packages/ui-web/src/feed.jsx` and `packages/ui-native/src/feed.jsx` kits, features-core hooks (`clubs/feed-v2.js`), the i18n pack `newFeed.*` (English, plus Hindi marked NEEDS REVIEW).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Ops and docs**                                             | Runbook `runbooks/feed.md` (kill switch, demo:remove, cache, mixing knobs). Clubs README (new), gossip and events READMEs, design-system feed section, ADRs as built, PROGRESS.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

## Verification

| Check                                                          | Result                                                                                                                                                                                                       |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| typecheck, lint, format:check, boundaries, contracts:check     | pass (local)                                                                                                                                                                                                 |
| API: `phase25/feed-mix.test.js` (mixing rules)                 | 16/16                                                                                                                                                                                                        |
| API: `phase25/feed-v2.integration.test.js`                     | 10/10                                                                                                                                                                                                        |
| API: `phase25/feed-v2-perf.integration.test.js`                | p95 **46.9 ms** (p50 26.5, p99 62.7, 300 requests at 4 at a time, cache off, 0 failures). Target < 300 ms.                                                                                                   |
| API: gossip anonymity walker (feed v2, gossip tab, highlights) | pass, no author key                                                                                                                                                                                          |
| API: events feed v2 address test                               | pass, no address, street or host id                                                                                                                                                                          |
| ui-web `feed.test.jsx`                                         | 10/10                                                                                                                                                                                                        |
| features-core `feed-v2.test.jsx`                               | 6/6                                                                                                                                                                                                          |
| web `feed-v2.test.jsx`                                         | 7/7                                                                                                                                                                                                          |
| mobile `feed-v2.test.jsx`                                      | 7/7                                                                                                                                                                                                          |
| Playwright `feed-v2.spec.js`                                   | browse For You, tabs, story, like, follow, double-tap gossip, event sheet + request to join, pending user sees locked actions; axe clean on the feed, the story viewer, the event sheet and the pending view |

### Mixing tests (`feed-mix.test.js`)

- update decay and event proximity scores
- college and follow boosts
- ordering
- gossip ratio, never more than two in a row, never gossip alone
- events cap only while club content remains
- counters carry across pages
- cursor round-trip and tamper refusal
- IST today/weekend windows

The integration test pages For You to the end and checks:

- unique keys
- every type present
- no three gossip cards in a row
- a tampered cursor is refused with 400

### Privacy

| Leak check        | Result                                                                                                                                                                                   |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anonymity         | No gossip author or club poster appears in any feed v2, tab or highlights answer. The `FORBIDDEN_KEYS` walker and the gossip anonymity walker both pass.                                 |
| Likes and follows | These return counts and the viewer's own state only.                                                                                                                                     |
| Event address     | No address in any feed, highlight or story: the events test matches no address, street or host id. The Playwright spec checks that the event card does not show the public address line. |
| Links             | Links always show their domain.                                                                                                                                                          |
| Logs              | No new PII in logs.                                                                                                                                                                      |

### Bundle (initial web JS, gzipped)

|                                          | Initial web JS (gzipped) |
| ---------------------------------------- | ------------------------ |
| Before (recorded last measurement, main) | 182.6 KB                 |
| After                                    | **185.6 KB** (+3.0 KB)   |

The target was ≤190 KB, with a budget of 200 KB. The feed page, the story viewer and the event
sheet are lazy chunks (`FeedV2Page`, `StoryOverlay`, `FeedCards`, `feed` strings).

## Screenshots (`docs/phases/assets`)

| View                                       | File                          |
| ------------------------------------------ | ----------------------------- |
| Before: classic feed                       | `phase15b-web-feed.png`       |
| After: For You                             | `phase25-web-feed.png`        |
| After: story viewer                        | `phase25-web-story.png`       |
| After: Gossip tab after double-tap ☕      | `phase25-web-gossip-tab.png`  |
| After: event sheet with join request       | `phase25-web-event-sheet.png` |
| After: pending profile with locked actions | `phase25-web-pending.png`     |

## Assumptions (safer or more private choice)

1. Followers are shown as a count on the club page only while `feed.v2` is on.
2. A pending profile is detected on the client from `profileState.status`. The server is the
   source of truth.
3. The student-event cap per page applies only while club content remains, so an events-only
   campus still fills pages.
4. Gossip never fills For You alone. A campus with only tea sees it in the Gossip tab.
5. Story seen state is stored only on the device (newest 100) and is never sent to the server.
6. Mobile stories do not auto-advance, so screen-reader users and slow readers keep control.
7. The 3/2/1-column breakpoints apply to the feed area (container queries), not the window: with the app's navigation beside it, a 1280 px window shows the centre and right rail only. Measuring the window clipped the right rail in testing.
8. The follow button's label is "Following {club}" with a pressed state, not "Unfollow", to
   satisfy WCAG label-in-name.
9. The image backfill script was not written. Old images show without size and colour; writing
   to production rows is the owner's call.
10. The Hindi strings for the feed are machine-quality and marked NEEDS REVIEW.
11. `club-feed.spec.js` keeps testing the classic feed (the default). The same semantics are
    checked under `feed.v2` in `feed-v2.spec.js`.
12. The e2e spec seeds the demo data around its own test user and removes it afterwards. It also
    turns `feed.v2` and `onboarding.v2` on for the run and back off afterwards.

## Known limitations

- Old images have no size or colour, so they show in a square frame.
- Other people's like counts update within the cache TTL (30 s).
- "New posts" is polled, not pushed.
- The before bundle figure is the last recorded measurement on main; it was not rebuilt in this
  run.

## Before enabling (owner)

1. On production, run this yourself:

   ```bash
   pnpm --filter @vouch/api demo:remove -- --i-know-this-is-production
   ```

   It was not run against production in this phase.

2. Review the Hindi strings.
3. Turn on `feed.v2` for staff, then for everyone (`docs/runbooks/feed.md`).
