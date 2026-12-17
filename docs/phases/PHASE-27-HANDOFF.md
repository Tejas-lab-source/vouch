# Phase 27 — Stabilisation & scaling prep: handoff

Resume with: "continue Phase 27 from PHASE-27-HANDOFF.md". Branch `claude/phase-27-stabilisation`
(from origin/main `cc051a6`). Never force-push. One PR "Phase 27: Stabilisation & scaling prep",
not merged.

## Stage status

| Stage                             | Status      | Commit      |
| --------------------------------- | ----------- | ----------- |
| 1 Repo & phase hygiene            | Done        | see git log |
| 2 Flaky tests                     | Not started |             |
| 3 Flags & config cleanup          | Not started |             |
| 4 Database safety                 | Not started |             |
| 5 Redis safety                    | Not started |             |
| 6 Multi-instance readiness        | Not started |             |
| 7 Visibility policy consolidation | Not started |             |
| 8 Tests where thin                | Not started |             |
| 9 Ops readiness + docs + PR       | Not started |             |

## Next step

Stage 2: reproduce `chat/games-decks.integration.test.js` under full load and web e2e
`radar.spec.js` "Hide me now"; find root causes.

## Assumptions

- A1 (Stage 1): the Phase 24 approval commit `97bd341` is cherry-picked as instructed, but the
  status table lists Phase 24 as "Awaiting owner approval" because the same request says to list
  19, 23 and 24 that way and not mark them approved. The owner should confirm Phase 24.
- A2 (Stage 1): Phase 26 is shown as "Merged (PRs #48–#51), awaiting owner approval" — merged
  code, no approval line recorded.

## Notes

- Verify after each chunk: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm boundaries`,
  `pnpm contracts:check`, affected tests.
