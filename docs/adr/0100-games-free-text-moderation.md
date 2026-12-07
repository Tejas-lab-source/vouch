# ADR 0100: Moderation of free text in games (Phase 22)

Status: accepted — pending owner review (written under the Phase 22 single-run approval, 2026-12-07).

## Decision

Every free-text input (truth and dare answers, Two Truths statements, Emoji Movie answer and guesses, 20 Questions secret, questions and guesses) goes through the same path as a chat message: the `chat.messageFilters` pipeline (length, link limiter, block check), then the chat scan rules (`message.flagged.v1` with the 5 messages before it). Anything chat would refuse is refused here with the same error. Emoji clues must be emoji only; 20 Questions answers are yes or no only.

**Pressure detection** is added on top (`domain/games/pressure.js`): phrases such as "do the dare or I'll unmatch", "you have to", "send it or ..." (English, Hindi, Hinglish). The recipient gets a gentle tip ("You can always skip or end a game") as the socket event `game.tip`; a second pressure message in a day from the same sender emits `message.flagged.v1` with rule `game_pressure` so moderators see it. The message itself is never blocked by pressure detection. Every game card has the normal Report button; the report evidence carries the cards because they are chat messages.

## As built (Phase 22 completion)

Implemented as decided; no deviation. Limits are env-tunable (`CHAT_GAMES_*`, see `docs/runbooks/chat-games.md`). Hindi and Hinglish text is flagged for native-speaker review and the legal drafts are pending lawyer review before `chat.games.v1` is turned on.
