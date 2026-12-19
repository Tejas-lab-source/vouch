# Flaky tests: root causes (Phase 27, Stage 2)

Both fixes are root-cause fixes. No retries, longer timeouts or skipped tests were added.

## 1. `chat/games-decks.integration.test.js` — a 500 "under full load"

**Symptom.** In full API runs, `GET /v1/admin/games/prompts?sort=skipped` sometimes answered 500
(`INTERNAL`). The test passed when run alone. The failing test took 278 ms, so this was not a slow
query or a timeout.

**Root cause.** It was a data bug, triggered by timing.

- `chat.gamesSweep` runs every five minutes, and its first step is `ensureSeeded()`, which inserts
  the 2,154 curated deck prompts.
- The seed store (`adapters/pg/game-stores.js`, `gamePrompts.seed`) called
  `JSON.stringify(options)` before inserting. The bulk-insert helper then encoded the value as
  jsonb a second time.
- Result: 1,323 rows were stored with `options` as a JSON **string** (`"[\"a\",\"b\"]"`)
  instead of an array.
- The admin list returned that string, and the response schema
  (`AdminGamePrompt.options: string[] | null`) rejected it. The rejection surfaced as a 500.
- A full run is long enough to cross a five-minute mark, and the cron then seeds the decks while
  the test is running. A file run alone almost never crosses one.

**Wider impact.** In-game, the `pair` / `quiz` cards built from seeded prompts carried `o` as a
string. Their `options.length` was the length of that string.

**Fix.**

- The seed stores real jsonb arrays (`tx.json`).
- Migration `20261231100000_chat_game_prompt_options_repair.sql` decodes rows that are already
  stored as strings. It is idempotent, makes no schema change apart from a check constraint
  `game_prompts_options_array`, and was verified on a scratch Postgres 17.

**Proof.** The new test runs the real `chat.gamesSweep` job, then lists with both sorts.

| Code          | Result                                                     |
| ------------- | ---------------------------------------------------------- |
| Old seed code | Fails: `expected [ 'string' ] to deeply equal [ 'array' ]` |
| Fixed code    | Passes 3 of 3 runs, together with the existing 3 tests     |

## 2. Web e2e `radar.spec.js` — "Hide me now" never appears (CI on `2976e3d`)

**Symptom.** After user B's consent flow, the "Hide me now" button never appeared, and the test
timed out after 20 s. User A's identical flow, a few seconds earlier, passed. The CI log shows the
failure at `radar.spec.js:88`.

**Root cause.** A client race in `packages/features-core/src/radar/index.js`. The steps:

1. Onboarding gives consent, then saves the visibility choice.
2. The visibility choice's `onSuccess` invalidates the session query, so a
   `GET /v1/radar/session` request starts.
3. Onboarding then starts the session, and the start's `onSuccess` called `setQueryData` with the
   started session.
4. If the GET had been answered before the start committed, but its response arrived after the
   start's, React Query stored the stale `off` state over the started session.
5. The session query does not poll while `off` (`refetchInterval` is false), so the screen stayed
   on "Start Radar" while Radar was actually on.

The mirror case also existed: a stale `visible` answer could undo "Hide me now". In production,
this race could leave a person believing Radar was off while it was on, which is a privacy
problem, not only a test problem.

**Fix.** Before writing the session that a start or stop returns, cancel any session read still
in flight (`queryClient.cancelQueries`). This is React Query's documented pattern for this case.
Web and mobile share the hook, so both apps get the fix.

**Proof.** `packages/features-core/test/radar-session-race.test.jsx` holds the stale GET until the
start (or stop) has been answered, so the race always happens. Without the fix, both tests fail
every time: `expected 'off' to be 'visible'` and `expected 'visible' to be 'off'`. With the fix,
they pass 10 of 10 runs. The web e2e `radar.spec.js` passes 3 of 3 with `--repeat-each 3`.
