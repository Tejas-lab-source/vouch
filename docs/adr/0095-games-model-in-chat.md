# ADR 0095: Game model inside chat (message kind + server-side state) (Phase 22)

Status: accepted — pending owner review (written under the Phase 22 single-run approval, 2026-12-07).

## Decision

Games live **inside the chat module** (no new module, role or schema registry entry). Reason: a game card is a chat message, it must take the conversation row lock and the next gapless `seq`, go through `chat.messageFilters`, the chat scan rules, retention, export and report evidence. A separate module would have to write chat's tables or call chat for every step; the in-module split (`domain/games`, `application/games`, `adapters/pg/game-stores.js`) keeps the code separate while reusing chat's transactions.

- **New message kind `game`.** Its `body` is a small JSON card (`{v:1, g:<game>, id:<gameId>, c:<card type>, ...public fields}`), at most 1000 characters. `message.send` still accepts only `text` (the `chat.length` filter refuses any other kind), so a client cannot forge a card.
- **Cards carry only public facts.** Invite, prompt, answer, reveal, summary, end. A card never holds a hidden value (a 20 Questions secret, a quiz pick before reveal, the lie in Two Truths): those live in `chat.games.hidden` and leave only through the viewer-specific view after the reveal rule says so.
- **Server-authoritative state.** `chat.games` holds the engine state (`state` public, `hidden` secret) under the conversation's row lock; every action is one transaction that loads the game `FOR UPDATE`, runs the pure engine (`domain/games/engine.js`), writes the new state, and inserts the resulting cards as chat messages. Clients never decide turns, counters or outcomes.
- **One active game per conversation** (partial unique index over `invited` and `active`).
- **Views.** `GET /v1/conversations/{id}/game` and the socket event `game.update` return the viewer's own view (their own pending picks, never the other player's before reveal).
- **Events** `chat.game_started.v1` and `chat.game_ended.v1` carry ids and counts only.
- A conversation that closes (unmatch, block, ban, deletion) ends its game in the same transaction; further game actions are refused with `CONVERSATION_CLOSED`.

## As built (Phase 22 completion)

- The card body is `{gid, g, c, ...public fields}` (not `{v, id, ...}`): `gid` is the game id, `g` the game, `c` the card type. A body over 1000 characters falls back to `{gid, g, c}`. The client reads cards only through `gameView`, never by parsing hidden values.
- The code lives in `domain/games/{engine,linter,pressure,text,view,catalog}.js`, `application/{games,game-decks}.js` and the chat adapters; all of it is inside the chat module as decided.
