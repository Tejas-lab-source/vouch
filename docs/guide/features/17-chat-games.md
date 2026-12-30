# Feature 17 · Chat games

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Inside a chat, a member can invite their match to a small game, such as Truth or Dare, Would You
Rather or Two Truths and a Lie. The game is played with cards that appear as special messages in
the chat. The server runs all the rules, so nobody can cheat or see hidden answers early. "Flirty"
questions only appear if **both** people turned them on.

## 2. Status and flag

**Status: Built but switched off.** Code defaults (`apps/api/src/platform/flag-registry.js` and
`packages/contracts/src/env.js`):

| Flag / setting                                                    | Default                                   |
| ----------------------------------------------------------------- | ----------------------------------------- |
| `chat.games.v1` (`CHAT_GAMES_ENABLED`)                            | off                                       |
| `chat.games.nudges` (`CHAT_GAMES_NUDGES_ENABLED`)                 | off                                       |
| `CHAT_GAMES_INVITES_PER_DAY`                                      | 6 per chat per day (both people together) |
| `CHAT_GAMES_INVITE_TTL_HOURS`                                     | 24                                        |
| `CHAT_GAMES_IDLE_HOURS`                                           | 72 (an untouched game ends quietly)       |
| `CHAT_GAMES_ACTIONS_PER_MINUTE`                                   | 60                                        |
| `CHAT_GAMES_INACTIVE_DAYS` / `CHAT_GAMES_NUDGES_PER_USER_PER_DAY` | 5 / 2                                     |

I cannot see the production Admin flags; these are the code defaults only.

## 3. What the user sees

1. In a chat, a game button (`GameButton`) opens the list of games (`getConversationGameCatalog`)
   with how many invites are left today.
2. They pick a game, "chill" or "flirty", the "general" or "campus" deck, and a language (English,
   Hindi or Hinglish). An invite card appears in the chat.
3. The other person sees "Accept" or "Decline" on the card (`GameCard`). The invite expires after
   24 hours.
4. They take turns. A game bar (`GameBar`) shows whose turn it is. Hidden answers are revealed
   together (`game.reveal`).
5. Either person can skip a question or end the game.
6. In Settings (`GameSettings`) they turn flirty questions and nudges on or off.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant A as Aarav app
  participant API as chat games
  participant P as Postgres
  participant B as Diya app
  A->>API: game.invite {game, intensity, deck, lang}
  API->>API: flag on, member, not blocked or banned, limits
  API->>P: insert game (invited) + invite card message
  API-->>A: game view
  API->>B: message.new (invite card) + game.update
  B->>API: game.accept
  API->>API: engine begin (pick prompts with a seed)
  API->>P: game active + first cards, chat.game_started.v1
  API->>A: game.update / message.new
  API->>B: game.update / message.new
  B->>API: game.answer {action}
  API->>API: engine act, text filters, scan, pressure check
  API->>P: save state + new cards
  API->>A: game.reveal when both answered
```

## 5. Full code flow

1. **Web:** `apps/web/src/features/games/GameButton.jsx` and `GameCard.jsx` use the hooks in
   `packages/features-core/src/games/index.js`: `useGamesEnabled` (reads the flag from
   `GET /v1/config`), `useGameCatalog`, `useConversationGame`, `useGameActions` and
   `parseGameCard` (a game card's `body` is JSON). Actions go over the socket (`game.invite`,
   `game.accept`, `game.decline`, `game.turn`, `game.answer`, `game.skip`, `game.end`) or the same
   REST routes (`POST /v1/conversations/{id}/game/...`).
2. **Socket routing:** `chatSocketHandlers` (`apps/api/src/modules/chat/adapters/socket/handlers.js`)
   maps each event to the use case in `apps/api/src/modules/chat/application/games.js`.
3. **Every action starts with the same checks:** `requireEnabled` (flag `chat.games.v1` →
   `FEATURE_DISABLED`), rate limit `chat:game:{me}` (60 a minute), `memberConversation`
   (`NOT_A_MEMBER`), and `requirePlayable` (the chat is open, nobody is blocked or banned →
   `FORBIDDEN`).
4. **Catalog:** `allowances` works out what is allowed. Flirty needs both people's
   `chat.game_settings.flirty`. The campus deck needs both people to have the same college. The
   list of games is `GAMES` in `apps/api/src/modules/chat/domain/games/catalog.js` (for example
   `truth_or_dare`, `would_you_rather`, `this_or_that`, `two_truths`, `compat_quiz`,
   `never_have_i_ever`, `emoji_movie`, `twenty_questions`, `guess_my_answer`).
5. **Invite:** `invite` → extra limit `chat:game:invite:{me}` (20 a minute) and checks the game,
   intensity and deck. In one transaction: lock the chat. If an invite is already open and not
   expired → `CONFLICT`. An expired one is ended (`chat.game_ended.v1`, reason `expired`). Count
   today's invites (`RATE_LIMITED` above 6). Insert into `chat.games` (status `invited`, with a
   random `seed`), and post an invite card (`postCards` inserts a `kind: game` message). If the
   other person is offline, it emits `message.created.v1` for a push. After the commit, `publish`
   sends `message.new` and `game.update` to both.
6. **Accept:** `accept` → `withOpenGame` locks the chat and the open game. Only the invitee may
   accept. `begin` (`apps/api/src/modules/chat/domain/games/engine.js`) picks prompts from
   `chat.game_prompts` with the seed (`pickPrompt`), so the order is fair and repeatable. It saves
   status `active`, posts the first cards, counts prompt use (`gamePrompts.bump`) and emits
   **`chat.game_started.v1`**.
7. **Play:** `actInGame` → `act(...)` in the engine checks the move for this player's slot. A
   wrong move → `VALIDATION_FAILED`, and a move out of turn → `CONFLICT`. Any text typed in the
   game goes through the same chat filters (`checkTexts` → `chat.messageFilters`). Then:
   - `flagTexts` (`apps/api/src/modules/chat/application/flagging.js`) runs the chat scan rules
     and emits `message.flagged.v1` like normal chat ([feature 16](16-chat.md)).
   - `isPressure` (`apps/api/src/modules/chat/domain/games/pressure.js`) spots pressure such as
     "send a pic". The first time, the other person gets a private safety tip (`game.tip`). A
     second time is flagged for review (`flagPressure`).
   - Hidden answers stay in `hidden` and are only sent with `game.reveal` when both have answered.
     `viewOf` gives each player only what they may see.
8. **Skip / decline / end:** `skipGame`, `decline` and `endGame` save the status and emit
   `chat.game_ended.v1` with a reason.
9. **Jobs** (`apps/api/src/modules/chat/manifest.js`):
   - `chat.games-sweep` (`*/5 * * * *`) → `sweep` ends expired invites and idle games.
   - `chat.game-nudges` (`17 * * * *`) → `nudges`, only with `chat.games.nudges` on. It suggests a
     game in quiet chats, with per-user and per-chat limits (`chat.game_nudges`), and emits
     `chat.game_nudge.v1`. Notifications `onGameNudge` sends a push if the person is not active.
10. **Staff:** the admin routes `/v1/admin/games/prompts` add, edit, lint (`lintPrompt` in
    `apps/api/src/modules/chat/domain/games/linter.js`) and retire prompts. The seed prompts live
    in `apps/api/src/modules/chat/domain/games/seed/` and are loaded once by `ensureSeeded`
    (in `games.js`). Deck admin is `makeGameDecks` (`apps/api/src/modules/chat/application/game-decks.js`).
11. **Settings:** `GET`/`PUT /v1/me/game-settings` (`flirty`, `nudges`) in `chat.game_settings`.

## 6. Data flow with fake examples

Socket `game.invite`:

```json
{
  "conversationId": "m-1…",
  "game": "would_you_rather",
  "intensity": "chill",
  "deck": "general",
  "lang": "en"
}
```

The answer is `{ "game": { "id": "g-1…", "game": "would_you_rather", "status": "invited", … } }`.

A game card message body (JSON inside the message):

```json
{ "g": "would_you_rather", "c": "invite", "i": "chill", "d": "general" }
```

## 7. Tables and Redis keys

`chat.games` (`status`, `state`, `hidden`, `ended_reason`), `chat.game_prompts`,
`chat.game_settings`, `chat.game_nudges`, `chat.messages` (`kind = 'game'`) and `safety.chat_flags`.
Redis: `platform:rl:chat:game:{uid}` and `platform:rl:chat:game:invite:{uid}`.

## 8. External services

None (Expo push for nudges and invites to offline people).

## 9. Security checks and limits

- The server runs the rules and keeps hidden answers secret until both have answered.
- Flirty content needs both people's consent. Campus decks need the same college.
- Game text goes through the chat filters and scan rules.
- Pressure gets a safety tip, then a flag.
- Invites: 6 per chat per day and 20 per minute. Actions: 60 per minute.

## 10. What can go wrong

| Problem                | Code                  | User sees                                                          |
| ---------------------- | --------------------- | ------------------------------------------------------------------ |
| Games turned off       | `FEATURE_DISABLED`    | No game button                                                     |
| Another invite is open | `CONFLICT`            | A "game unavailable" message (`gameErrorKind` gives `unavailable`) |
| Too many invites today | `RATE_LIMITED`        | A "try later" message (`gameErrorKind` gives `rate`)               |
| Blocked or banned      | `FORBIDDEN`           | The game cannot start                                              |
| Chat closed            | `CONVERSATION_CLOSED` | "This conversation has ended."                                     |

## 11. Tests that cover it

- `apps/api/test/modules/chat/games.integration.test.js`, `games-engine.test.js`,
  `games-linter.test.js`, `games-decks.integration.test.js`, `games-ops.integration.test.js` and
  `games-perf.integration.test.js`.
- `packages/features-core/test/games.test.js` and `apps/web/e2e/games.spec.js`.

## 12. Summary

1. Games are cards inside a chat, run by a server-side engine.
2. Off by default (`chat.games.v1`).
3. Invite, accept, play, reveal and end, each checked for membership, blocks and limits.
4. Flirty needs both people to agree. Pressure gets a tip, then a flag.
5. Jobs end idle games and (if enabled) nudge quiet chats.
