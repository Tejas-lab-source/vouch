# Phase 27 — Stabilisation & scaling prep: handoff

Resume with: "continue Phase 27 from PHASE-27-HANDOFF.md". Branch `claude/phase-27-stabilisation`
(from origin/main `cc051a6`). Never force-push. One PR "Phase 27: Stabilisation & scaling prep",
not merged.

## Stage status

| Stage                             | Status      | Commit      |
| --------------------------------- | ----------- | ----------- |
| 1 Repo & phase hygiene            | Done        | see git log |
| 2 Flaky tests                     | Done        | d926f5a     |
| 3 Flags & config cleanup          | Done        | see git log |
| 4 Database safety                 | Done        | see git log |
| 5 Redis safety                    | Done        | see git log |
| 6 Multi-instance readiness        | Done        | see git log |
| 7 Visibility policy consolidation | Done        | see git log |
| 8 Tests where thin                | Done        | see git log |
| 9 Ops readiness + docs + PR       | In progress | see git log |

## Next step

Stage 9 ops done (deploy preflight, deploy-secrets.md, Grafana contact point check +
alerts-setup.md, restore-drill.md, launch checklist). Remaining: completion report
`docs/phases/phase-27-stabilisation-completion-report.md`, PROGRESS "Report sent", full API
suite, PR "Phase 27: Stabilisation & scaling prep" (not merged), CI green, final message.

## Assumptions

- A1 (Stage 1): the Phase 24 approval commit `97bd341` is cherry-picked as instructed, but the
  status table lists Phase 24 as "Awaiting owner approval" because the same request says to list
  19, 23 and 24 that way and not mark them approved. The owner should confirm Phase 24.
- A2 (Stage 1): Phase 26 is shown as "Merged (PRs #48–#51), awaiting owner approval" — merged
  code, no approval line recorded.

- A3 (Stage 2): the chat-games root cause was a data bug (double-encoded `options`); fixing the
  seed changes what players see in seeded pair/quiz cards (now real options). This is a bug fix,
  not a feature. The repair migration is data-only plus a check constraint.

- A4 (Stage 3): the admin Flags page now lists every registered flag, including the four recs
  flags with code-only defaults (`recs.ranking.v1`, `recs.learning`, `recs.cf`,
  `recs.experiments`), not only the three named in the request; listing changes nothing until an
  admin saves a flag.
- A5 (Stage 3): `.env.example` keeps `FEED_ENABLED=true` for local development, and the API test
  harness and e2e stack set it on, because the suites were written with the feed on. The code
  default and production are off.
- A6 (Stage 3): `GRIEVANCE_OFFICER_NAME`/`EMAIL` were removed as unused; the officer's details
  live in `NOTICE_PLACEHOLDERS` (packages/i18n). Owner item C1 is unchanged.

- A7 (Stage 4): the migration runner applies all files in one transaction, so the two new
  indexes use `CREATE INDEX IF NOT EXISTS` (not CONCURRENTLY); docs/ops/database.md gives the
  CONCURRENTLY statements to pre-create them on a large production table.
- A8 (Stage 4): `CHAT_RETENTION_DAYS` purges skip conversations where either person is under a
  legal hold (safer). The existing 30-day purge of closed conversations is unchanged.
- A9 (Stage 4): Render's exact `max_connections` for basic-1gb is not published in the repo;
  the pool math assumes about 100 and asks the owner to confirm with `SHOW max_connections`.

- A10 (Stage 5): the cache Redis keeps `noeviction`; `allkeys-lru` is not recommended yet
  because OTP, rate-limit and a few permanent work keys live there. The memory gauge reads the
  cache Redis only (follow-up once a split happens).

- A11 (Stage 6): cost figures in the scaling plan are Render list prices as used in
  docs/infrastructure.md; the user-count triggers are rough estimates, metrics triggers rule.

- A12 (Stage 7): SQL pre-filters stay (speed); the policy is enforced in JS where the modules
  already decide in JS, and equivalence with the SQL is proven by the Postgres matrix. Known
  differences between surfaces (read check and cold deck skip dealbreakers; events use their own
  audience rule) are documented, not changed.

- A13 (Stage 8): clubs already had wide integration coverage (phase15b, phase25, phase26), so
  Stage 8 adds seeded random invariants for the feed v2 mix rather than more fixtures. Finding
  F-S8-1 (trailing gossip shown only when it fits on the last page) is recorded, not changed:
  no behaviour changes in this phase.

- A14 (Stage 9): the Grafana sync treats a contact point as able to deliver when at least one
  of its integrations is a real email (no `example.*` or `<…>` placeholder) or a Telegram one
  with a bot token and chat id; other integration types are accepted as-is (safer to allow
  than to block a working Slack/webhook point).

## Notes

- Verify after each chunk: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm check:boundaries`,
  `pnpm contracts:check`, affected tests.
