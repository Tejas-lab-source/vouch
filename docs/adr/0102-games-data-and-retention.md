# ADR 0102: Games: data and retention (Phase 22)

Status: accepted — pending owner review (written under the Phase 22 single-run approval, 2026-12-07).

## Decision

Game cards are chat messages: same retention (until account deletion, or closed + 30 days), deletion, own-data export and lawful-request rules. Hidden state (`chat.games.hidden`: the 20 Questions secret, quiz and pick answers before reveal, the Two Truths lie) is stored server-side only, is never in a message, event, log or metric, is cleared when the game ends (the secret is revealed to both at the end, then removed from `hidden`), and the game row goes with the conversation (`ON DELETE CASCADE` through the conversation purge) and with the user on `user.deleted.v1`. No prompt text, answer or free text appears in logs, Sentry or metric labels; events carry ids and counts.

## As built (Phase 22 completion)

Implemented as decided; no deviation. Limits are env-tunable (`CHAT_GAMES_*`, see `docs/runbooks/chat-games.md`). Hindi and Hinglish text is flagged for native-speaker review and the legal drafts are pending lawyer review before `chat.games.v1` is turned on.
