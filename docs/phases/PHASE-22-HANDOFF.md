# Phase 22 handoff (chat games)

Branch: `claude/phase-22-chat-games` (from origin/main after PR #22). Resume with: "continue Phase 22 from PHASE-22-HANDOFF.md".
Keep this file current at each checkpoint; delete the "in progress" notes when the phase is complete.

## Done (committed and pushed)

- Stage 0: ROADMAP/PROGRESS rows, `docs/phases/PHASE-22.md`, ADRs 0095-0102 (accepted, pending owner review).
- `apps/api/src/modules/chat/domain/games/`: `catalog.js`, `text.js`, `engine.js` (pure engine, 9 games), `linter.js` (`lintText`, `lintPrompt(body,{campus,choice})`, `isChoiceKind`), `pressure.js`, `seed/*` (tod, pairs, quiz, nhie, campus, `index.js` -> `buildSeedPrompts()` with stable `seedKey`; >=50 per game/intensity/language, 6 campus per prompt game x 3 langs).
- Tests (all green): `apps/api/test/modules/chat/games-engine.test.js` (30), `games-linter.test.js` (64).

## Design decided for the rest (follow it)

- Message kind `game`: `MessageKind` becomes `['text','game']`; `message.send` payload stays text-only. A game message body is the JSON of one card (<= 1000 chars). Cards use slots (0 = inviter, 1 = invitee), no user ids.
- Tables (chat schema, expand-only migration): `games` (one open per conversation via partial unique index; `state` jsonb public, `hidden` jsonb never leaves the server except via `viewOf`), `game_settings` (user_id, flirty default false, nudges default true), `game_prompts` (seed_key unique, game, kind, intensity, deck, lang, college_id null = template, text, options jsonb, status active/retired, shown_count, skip_count), `game_nudges` (conversation_id, user_id, kind, sent_at).
- Application `application/games.js` inside chat: invite (rate limit + per-conversation/day cap `CHAT_GAMES_INVITES_PER_DAY`, TTL `CHAT_GAMES_INVITE_TTL_HOURS`, flirty needs BOTH users' `game_settings.flirty`, campus needs same college), accept/decline (silent), act (turn/answer/skip/end via engine under the conversation row lock), cards posted as `kind:'game'` messages in the same tx, `chat.game_started.v1` / `chat.game_ended.v1` (ids and counts only), `game.update` socket (per-viewer `viewOf`), `game.tip` (pressure), moderation of free text via `chat.messageFilters` + `scanMessage` -> `message.flagged.v1`, pressure detection (`isPressure`) -> tip, flag on repeat. Close/end on conversation close (match.unmatched, user.blocked, user.deleted, ban). Sweeper job expires invites and idle games; nudge job behind `chat.games.nudges` emits an event, notifications pushes it (prefs + quiet hours).
- Flags: `chat.games.v1` (env `CHAT_GAMES_ENABLED`, default false), `chat.games.nudges` (env `CHAT_GAMES_NUDGES_ENABLED`, default false) in `platform/config-route.js`; both false in `render.yaml` and `.env.example`.
- Socket events (zod, membership checked, rate limited): client `game.invite, game.accept, game.decline, game.turn, game.answer, game.skip, game.end`; server `game.update, game.reveal, game.tip`. REST fallbacks under `/v1/conversations/{id}/game...`, `GET/PUT /v1/me/game-settings`, admin deck CRUD + lint + skip stats (`/v1/admin/game-prompts...`, audited).
- Reuse errors: NOT_FOUND, NOT_A_MEMBER, CONVERSATION_CLOSED, CONFLICT, FORBIDDEN, RATE_LIMITED, VALIDATION_FAILED.
- Phase 21 lesson: register every new table/migration/module in repo-wide registries (db helper, migrations/roles tests, consistency job + grants, admin panel lists, grafana MODULE_GAUGES); run the whole API suite dirs before pushing.

## Status update (latest commit 0c1174b on branch claude/phase-22-chat-games)

Done and pushed: contracts, migrations (+platform grants, consistency USER_DATA, user-data test), stores, application (invite/accept/decline/act/skip/end/sweep/nudges), deck manager API + admin panel `chat.game-decks`, socket + REST wiring, notifications `game.nudge` template/consumer, metrics (`vouch_chat_games_*`, `vouch_chat_game_*`), Grafana dashboard `chat-games.json` + alert `vouch-chat-game-reports`, tests: engine 30, linter 64, integration 11, ops integration 4 (sweeper, nudge caps/opt-out, seeding idempotent/retired, log hygiene). Full `test/db test/modules/chat test/modules/admin test/platform test/scripts` was green except the user-data registry (fixed).

## Left to do

1. Clients: `packages/features-core/src/games/index.js` hooks; i18n en+hi; web (ConversationView: picker sheet, invite card, game cards, Skip/End always visible, settings toggles, reduced motion) + mobile equivalents + component tests; admin uses declarative panels (verify create form + lint).
2. Tests: Playwright e2e (WYR + quiz, ToD skip, end, report a card), mobile component tests, in-process load p95 (+ k6 optional).
3. Docs: ADRs as built, module README, `docs/runbooks/chat-games.md` (+ OPERATIONS anchor `vouch-chat-game-reports`), community guidelines + privacy notice DRAFT (no `PRIVACY_NOTICE_VERSION` bump), design-system, ARCHITECTURE, ROADMAP, PROGRESS ("Report sent"), `docs/phases/phase-22-chat-games-completion-report.md`.
4. Run lint/tsc/prettier/boundaries/contracts:check + the whole API suite dirs; open PR "Phase 22: Chat Games (flags off)" (do not merge), watch CI green, one final message.
