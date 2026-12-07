# ADR 0097: Intensity levels: chill and flirty only (Phase 22)

Status: accepted — pending owner review (written under the Phase 22 single-run approval, 2026-12-07).

## Decision

`chill` is the default. `flirty` is romantic but never explicit and is available only when **both** players turned on "Flirty games" in their own settings (default off; `chat.game_settings.flirty`) **and** the invite selects it. Both settings are re-checked at accept time. There is no explicit level and no code path that could add one: the intensity enum has two values and the deck linter rejects sexual wording in every deck. Games without prompt decks (Two Truths, Emoji Movie, 20 Questions) are `chill` only.

## As built (Phase 22 completion)

Implemented as decided; no deviation. Limits are env-tunable (`CHAT_GAMES_*`, see `docs/runbooks/chat-games.md`). Hindi and Hinglish text is flagged for native-speaker review and the legal drafts are pending lawyer review before `chat.games.v1` is turned on.
