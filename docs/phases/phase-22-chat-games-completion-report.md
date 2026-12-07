# Phase 22 — Chat Games: completion report

Status: **Report sent** (flags off; pull request open, not merged).

## What was built

Nine games (Truth or Dare, Would You Rather, This or That, Two Truths and a Lie, Compatibility Quiz, Never Have I Ever,
Emoji Movie Guess, 20 Questions, Guess My Answer) plus a Campus Edition, inside the chat module (ADR 0095).

- **Engine and state:** pure engine; public `state` + server-only `hidden`; per-viewer `gameView`; cards are chat messages of kind `game`.
- **Consent:** invite → accept / decline (silent "Maybe later"), 24 h expiry, daily invite cap per conversation, one game per conversation, Skip/End anytime, no scores or streaks. Block, unmatch, ban, deletion end the game.
- **Levels:** CHILL by default; FLIRTY only when both people turned it on.
- **Decks:** 2154 seeded prompts (718 each in English, Hindi, Hinglish), 108 campus templates; versioned, admin-managed (add, edit, retire, skip-rate ordering); Hindi/Hinglish flagged for native review; deck linter (EN/HI/Hinglish).
- **Safety:** free text through chat filters and scan; pressure detection → tip, repeated → `game_pressure` flag; every card has Report (evidence = last 20 messages).
- **Nudges:** `chat.games.nudges`, neutral card, caps, opt-out.
- **Ops:** metrics, Grafana dashboard "Vouch — Chat games", alert `vouch-chat-game-reports`, sweeper and nudge jobs, runbook.
- **Clients:** web, mobile, admin; English and Hindi; Direction E tokens; a11y; reduced motion.

## Tests

| Suite                                     | Count          |
| ----------------------------------------- | -------------- |
| Engine unit                               | 30             |
| Deck linter                               | 64             |
| API integration (games, ops, decks, perf) | 11 + 4 + 3 + 1 |
| features-core                             | 100 (5 new)    |
| Web component                             | 29 (7 new)     |
| Mobile component                          | 31 (6 new)     |
| Admin                                     | 11             |
| i18n                                      | 26             |
| Playwright e2e (games.spec.js)            | 2              |

**Deck linter:** all seeded prompts pass; the bad corpus (photos, meetings, places, contact details, money, sexual, dangerous; EN/HI/Hinglish) is rejected.
**Hidden-state leak tests:** pass — no hidden value (20 Questions secret, quiz picks, Two Truths lie) appears in any other player's view, card, event or export before the reveal.
**Latency:** in-process p95 of game actions 171 ms (target 800 ms); `load/k6/chat-games.js` provided for a real run.

## Assumptions

- Games are inside the chat module rather than a new module (retention, export, filters and report evidence reused).
- Safer/more private choices: flags off everywhere; decline is silent; no push text carries game content; hidden state emptied when a game ends; Campus prompts only for people in the same college; game text never logged.
- No user-written prompts; Hindi/Hinglish are drafts for native review.
- `PRIVACY_NOTICE_VERSION` not bumped; legal text is draft only.
- Missing production credentials are non-blocking (fakes used in tests).

## Known limitations and residual risks

- Hindi/Hinglish prompts and UI strings need native-speaker review.
- Legal drafts need lawyer review.
- Linter is rule-based; novel phrasing can slip through, hence retire-at-once and the report alert.
- Free-text answers in games are as exposed to abuse as chat text (same filters, no extra).
- Latency measured in-process on a small data set; run the k6 script against staging.

## Before turning `chat.games.v1` on (owner)

1. Native-speaker review of Hindi and Hinglish decks and strings.
2. Lawyer review of `docs/legal/privacy-notice-games-draft.md` and `community-guidelines-games-draft.md`; decide on a notice version bump.
3. Run `load/k6/chat-games.js` against staging.
4. Turn on for an allowlist only, watch the dashboard and report alert (`docs/runbooks/chat-games.md`), then widen. Turn `chat.games.nudges` on later, separately.
