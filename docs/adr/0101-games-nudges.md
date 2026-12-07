# ADR 0101: Game nudges (Phase 22)

Status: accepted — pending owner review (written under the Phase 22 single-run approval, 2026-12-07).

## Decision

Behind the sub-flag `chat.games.nudges` (off). A job finds (a) a match with no messages after 24 h and (b) a conversation inactive for `CHAT_GAMES_INACTIVE_DAYS` and posts **one** suggestion card in the chat ("Break the ice with Would You Rather?"), plus at most one push when the recipient's notification preferences allow it and it is outside quiet hours. Hard caps: one nudge per conversation per week, `CHAT_GAMES_NUDGES_PER_USER_PER_DAY` per user per day. A user can turn game nudges off in settings (`chat.game_settings.nudges`, default on, effective only while the sub-flag is on); a conversation where either person turned nudges off gets none. The nudge card is not a game and starts nothing.

## As built (Phase 22 completion)

Implemented as decided; no deviation. Limits are env-tunable (`CHAT_GAMES_*`, see `docs/runbooks/chat-games.md`). Hindi and Hinglish text is flagged for native-speaker review and the legal drafts are pending lawyer review before `chat.games.v1` is turned on.
