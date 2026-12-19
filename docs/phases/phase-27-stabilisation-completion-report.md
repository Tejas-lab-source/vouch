# Phase 27 — Stabilisation & scaling prep: completion report

Branch `claude/phase-27-stabilisation` (from origin/main `cc051a6`), one pull request
"Phase 27: Stabilisation & scaling prep", not merged. No new features. The only things users can
notice are bug fixes, listed in "Behaviour changes" below. Owner decisions made during the run
are recorded as A1–A14 in `PHASE-27-HANDOFF.md` ("Assumptions").

## Commits

| Stage                  | Commit                       | Summary                                                                      |
| ---------------------- | ---------------------------- | ---------------------------------------------------------------------------- |
| 1 Repo & phase hygiene | `11787f2`, `a20300d`         | Phase 24 approval cherry-picked; status table in line with main; branch list |
| 2 Flaky tests          | `d926f5a`                    | Two root-cause fixes (below)                                                 |
| 3 Flags & config       | `5fe0d4e`                    | One flag registry; `club.feed` off by default; dead env vars removed         |
| 4 Database safety      | `00ae401`                    | Idle-in-transaction timeout, two indexes, pool math, optional chat retention |
| 5 Redis safety         | `e4a47da`                    | TTL audit and fixes, TTL guard test, optional Redis split                    |
| 6 Multi-instance       | `4cc71a4`                    | Two-instance test, scaling plan, ADR 0130                                    |
| 7 Visibility policy    | `17b32e6`                    | One shared policy, equivalence proven, ADR 0131                              |
| 8 Tests where thin     | `34b5ea4`, `2e73a76`         | Admin roles and appeals, restrictions, notifications, feed mix, trainer      |
| 9 Ops readiness        | `da666b0`, `a36b2e7`, report | Deploy preflight, Grafana contact point check, restore drill, checklist      |

## Flaky tests: root causes (`docs/review/flaky-tests-phase-27.md`)

1. **`chat/games-decks` 500 under full load.** This was a data bug that showed up depending on
   timing.
   - The game-prompt seed called `JSON.stringify(options)`, and the bulk insert then encoded it
     a second time, so 1,323 rows stored `options` as a JSON string.
   - The five-minute `chat.gamesSweep` seeds the decks. A full run crosses a five-minute mark;
     the admin list response schema then rejected the string, which surfaced as a 500.
   - Fix: the seed stores real jsonb arrays, and an idempotent repair migration
     (`20261231100000`) adds a check constraint.
   - Side effect: the in-game pair and quiz cards now get real option arrays.
2. **Radar client race ("Hide me now" missing).** A stale session read that was still in flight
   overwrote the start/stop state. Fix: `cancelQueries` before the optimistic update. A test
   reproduces the race.

No retries, longer timeouts or skips were added.

## Flags and environment variables removed

- **Removed env vars (never read):**
  - `BREVO_API_KEY`
  - `GRIEVANCE_OFFICER_NAME`, `GRIEVANCE_OFFICER_EMAIL` (the officer's details live in
    `NOTICE_PLACEHOLDERS`)
  - `EVENTS_ADDRESS_SECRET`
  - `METRICS_ENABLED`
  - An env-usage test now fails on a declared-but-unread variable.
- **Flags:**
  - One registry (`platform/flag-registry.js`, enforced by a test) feeds the admin Flags page.
  - `club.feed` code default changed to **off**, matching production; staging stays on.
  - `profile.privacy.v1` follows its env var like the other flags.
  - No flag was deleted; removal criteria are per flag in `docs/ops/flags.md`.

## Indexes added (expand-only, `CREATE INDEX IF NOT EXISTS`)

| Index                             | For                    | Before → after (seeded data) |
| --------------------------------- | ---------------------- | ---------------------------- |
| `clubs.posts_published_feed`      | feed v1 / v2 page read | 42 → 0.3 ms, 28 → 1 ms       |
| `chat.conversations_open_created` | games nudge sweep      | 667 → 2.7 ms                 |

Also new:

- `idle_in_transaction_session_timeout` of 30 s on every module transaction
  (`DATABASE_IDLE_IN_TX_TIMEOUT_MS`).
- Optional `CHAT_RETENTION_DAYS` purge: off unless set, and it skips legal holds.

## Redis TTL fixes

- The block cache `safety:blocked:*` had no TTL; one suite run left 743 such keys. They now
  expire after 7 days.
- The feed version key now sets INCR and EXPIRE atomically in one MULTI, so a crash between the
  two can no longer leave a key without a TTL.
- `test/platform/redis-ttl.test.js` fails on any new Redis write without a TTL, unless the write
  carries a `redis-ttl:` reason comment.
- Keys that are permanent by design are listed in `docs/ops/redis.md`: taste dirty/off sets, the
  pass buffer, radar geo sets and clusters, and BullMQ internals.
- Optional `REDIS_QUEUE_URL`, `REDIS_CACHE_URL` and `REDIS_SOCKET_URL` all default to
  `REDIS_URL` (ADR 0129).

## Multi-instance findings

Nothing needed fixing.

- Socket.IO uses the Redis adapter and WebSocket transport only, so no sticky sessions are needed.
- No per-user state is kept in process.
- Job schedulers and the outbox relay run once across instances.
- Caches are shared in Redis.
- Graceful drain and client reconnect backoff already exist.
- A new test runs `all` + `serve` + a second `worker` and checks:
  - a message is delivered across instances;
  - a block closes the conversation on both instances;
  - a flag change is visible on the other instance at once, with one broadcast and one audit
    row;
  - each scheduler runs once.
- `docs/ops/scaling-plan.md` has five render.yaml steps with triggers and costs: $81 → about $282
  a month. render.yaml itself is unchanged.

## Visibility-policy equivalence results

- There is now one policy, `packages/domain/src/visibility.js` (`@vouch/domain/visibility`),
  used by discovery, profiles, Radar, Search and events.
- Behaviour was captured **before** the refactor in two ways:
  - **Pure matrix:** 273,504 combinations of the six settings × viewer/target facts, with a hash
    per surface. Legacy and policy agree on every row, and the hashes are unchanged after the
    refactor.
  - **Real Postgres matrix:** 24 changed students × 3 viewer settings, run through the real deck
    build (SQL + filters), the read check, eligibility and match-exempt eligibility. All agree
    with the policy.
- Search also filters its SQL rows through the policy (defence in depth).
- Known differences between surfaces are documented, not changed (`docs/privacy/visibility-model.md`):
  - the read check and the cold deck skip dealbreakers;
  - events use their own audience rule;
  - the requests list shows blocked requesters with a null card.

## Tests added

About 50 new test cases in 17 new files, plus extended files.

- **Platform:**
  - flag registry
  - env usage
  - Redis TTL guard
  - Redis split
  - deploy preflight (4)
  - Grafana contact point (4 added to `grafana.test.js`)
- **Database:**
  - migration and kernel timeout checks
  - chat retention days
  - games sweep proof
- **Client:** Radar session race (features-core).
- **Phase 27 folder:**
  - multi-instance (4)
  - visibility matrix (3)
  - visibility equivalence (2)
  - admin roles and appeals (3)
  - feed v2 mixing invariants (600 seeded inputs)
- **Admin:** role declarations for every admin action; high-risk actions are admin-only.
- **Safety:** restriction lifecycle: conflict, expiry, replace, nightly lift, auto review.
- **Notifications:**
  - decisions: preference, quiet hours, batching, security notices, duplicates
  - fan-out: every device, dead tokens, block cancel, no device
  - likes digest batching
- **Recs trainer:** a CSV fixture is loaded, then one training step runs (Python, CI job
  "Recommendation trainer").

### Finding F-S8-1 (not changed)

A trailing gossip item after the last club item is shown only if it fits on that last page,
because gossip never continues the feed alone. So the last page of a short feed can differ by one
gossip item depending on page size. Nothing breaks; this is recorded for the feed owner.

## Ops readiness

- **Deploy workflow:** before deploying, it names every missing GitHub secret or variable per
  environment (`scripts/deploy-preflight.js`). See `docs/runbooks/deploy-secrets.md`, which also
  covers the Render auto-deploy alternative.
- **Grafana:** `infra/grafana/sync.js` stops before uploading anything unless the contact point
  exists and has a real recipient. Setup: `docs/runbooks/alerts-setup.md` (email or Telegram).
- **Restore drill:** `docs/runbooks/restore-drill.md` runs monthly into a scratch database. It
  explains how to log the result in `restore.md` and when to open an incident.
- **Launch checklist:** new lines for the deploy preflight, the alert contact point and drill
  cleanup, and a "Stabilisation (Phase 27)" section.

## Behaviour changes users could notice (bug fixes only)

- Seeded pair/quiz game cards show real options (previously a broken string).
- The Radar "Hide me now" button no longer disappears after a quick start/stop.
- `club.feed` defaults to off in code. Production already ran with it off, so nothing changes
  there.

## Verification

- Static checks after the last edit: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`,
  `pnpm check:boundaries`, `pnpm contracts:check` all pass.
- Full API suite: see the pull request description. CI runs every job.

## Owner action list

1. **Approvals.**
   - Confirm Phase 24 (A1).
   - Confirm Phase 26 (A2).
   - Review this PR and send "Approved: Phase 27 complete" when satisfied. Claude does not merge.
2. **Database.**
   - Run `SHOW max_connections;` on `vouch-db` and record it in `docs/ops/database.md`.
   - If the production tables are large, pre-create the two indexes `CONCURRENTLY` before
     deploying.
3. **Chat retention.** Decide `CHAT_RETENTION_DAYS` with the lawyer. Leave it unset until then.
4. **GitHub.** Set the secrets and variables listed in `docs/runbooks/deploy-secrets.md` for
   `staging` and `production`. The first deploy run names any that are missing.
5. **Grafana.**
   - Create a real contact point (email or Telegram) using `docs/runbooks/alerts-setup.md`.
   - Run `node infra/grafana/sync.js`, then `--test-alert` and `--clear-test-alert`.
6. **Restore drill.**
   - Run the first drill on Render (`docs/runbooks/restore-drill.md`) and log it.
   - Delete the scratch database afterwards.
7. **Branches.** Delete the stale branches listed in `docs/ops/branch-cleanup.md`. Claude does not
   delete branches.
8. **Grievance officer.** Fill in `NOTICE_PLACEHOLDERS` with the officer's details (item C1, with
   the lawyer).
9. **Scaling.** Read the triggers in `docs/ops/scaling-plan.md`. Each step is a render.yaml change
   that the owner merges.
10. **Feed owner.** Note finding F-S8-1. No action is needed unless the trailing gossip item
    should always show.
