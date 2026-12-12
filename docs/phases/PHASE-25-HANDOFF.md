# Phase 25 hand-off

Branch: `claude/phase-25-feed-redesign` (from origin/main `4e38212`). Never force-push, do not merge.

Resume with: "continue Phase 25 from PHASE-25-HANDOFF.md". The owner's full request is in the
session; the plan is `docs/phases/PHASE-25.md` and ADRs 0122–0128.

## Done

- Stage 0: demo-data production guard (+ test), official club cannot be hidden (+ test), gossip
  reaction/report refresh every feed cache (+ test), single `.w-segmented`, design-system colours,
  roadmap/progress rows, plan, ADRs 0122–0128.

## Remaining checklist

- [ ] Stage 1 backend: likes, saves, follows, pending checks, image dims, cover 1080, audience on
      event cards, `feed.v2` flag + env, demo column
- [ ] Stage 2 backend: `GET /v1/feed/v2`, `GET /v1/feed/highlights`, tests (mixing, privacy walkers)
- [ ] Stage 3 web components + feed v2 UI + e2e
- [ ] Stage 4 mobile
- [ ] Stage 5 perf, docs, runbook, report, PR, CI green

## Failing tests

None known.
