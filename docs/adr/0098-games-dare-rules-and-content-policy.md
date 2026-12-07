# ADR 0098: Dare rules and content policy (Phase 22)

Status: accepted — pending owner review (written under the Phase 22 single-run approval, 2026-12-07).

## Decision

Dares are things done **inside the chat**: a song, a GIF, an emoji story, a compliment, a fun fact, a pickup line. They never ask for photos or videos, meeting up, location, hostel or room, phone number or social handles, money or UPI, anything sexual, or anything dangerous or illegal. Voice notes are not a dare type (chat has no voice notes). Campus Edition never asks where someone lives, sleeps, studies alone or is right now; picks about shared places (the best canteen dish, a fest event, a club) are fine.

A **deck linter** (`domain/games/linter.js`) enforces this in English, Hindi and Hinglish, on normalised text (the Gossip normaliser folds case, accents, leetspeak and spacing so `s3nd m3 a p1c` is caught). It runs in three places: a unit test that fails CI if any seeded prompt violates it, the admin create/edit endpoints (a failing prompt is refused with the rule that matched), and the seed loader (a violating prompt is never inserted). The linter is deliberately conservative: a false positive blocks a prompt, which is cheaper than a harmful prompt reaching two people.

## As built (Phase 22 completion)

Implemented as decided; no deviation. Limits are env-tunable (`CHAT_GAMES_*`, see `docs/runbooks/chat-games.md`). Hindi and Hinglish text is flagged for native-speaker review and the legal drafts are pending lawyer review before `chat.games.v1` is turned on.
