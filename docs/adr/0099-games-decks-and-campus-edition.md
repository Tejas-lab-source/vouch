# ADR 0099: Curated prompt decks and Campus Edition (Phase 22)

Status: accepted — pending owner review (written under the Phase 22 single-run approval, 2026-12-07).

## Decision

Prompts are rows in `chat.game_prompts`: game, kind, intensity, language (`en`, `hi`, `hinglish`), deck (`general` or `campus`), optional `college_id`, body, status, version, shown and skipped counters. Seeds are shipped in code, loaded idempotently by a stable `seed_key`, and never overwrite an admin's edit or retirement. Admins (admin role only, audited) create, edit (a new version replaces the old row) and retire prompts; there are no user-written prompts in v1.

Campus Edition: a deck of `campus` prompts with `college_id` null (the generic template admins copy) or a specific college. A game on the campus deck needs both players at the **same college**; the pool is that college's prompts plus the generic template, so a college's prompts are never shown to players of another college. Hindi and Hinglish seeds are marked "pending native-speaker review" in the admin panel. Prompts skipped often are counted so admins can retire them (`skipped / shown` shown in the deck panel).

## As built (Phase 22 completion)

Implemented as decided; no deviation. Limits are env-tunable (`CHAT_GAMES_*`, see `docs/runbooks/chat-games.md`). Hindi and Hinglish text is flagged for native-speaker review and the legal drafts are pending lawyer review before `chat.games.v1` is turned on.
