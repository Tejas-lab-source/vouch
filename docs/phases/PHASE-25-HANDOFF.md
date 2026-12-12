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

## Remaining checklist

- [x] Stage 1 backend
- [x] Stage 2 backend
- [ ] Stage 3 web components + feed v2 UI + e2e
- [ ] Stage 4 mobile
- [ ] Stage 5 perf, docs, runbook, report, PR, CI green

## Failing tests

None known.
