# Runbook — Chat games (Phase 22)

Games are controlled by two runtime flags: **`chat.games.v1`** (the whole feature) and **`chat.games.nudges`** (the
occasional game suggestion). Both are **off in production** until the owner has the legal review
(`docs/legal/privacy-notice-games-draft.md`, `docs/legal/community-guidelines-games-draft.md`), a native-speaker review of
the Hindi and Hinglish decks, and has run the deck through a person's eyes (see "Before turning it on"). No redeploy is
needed for the steps below; flag changes take effect within 30 s.

## Defaults

| Environment       | `CHAT_GAMES_ENABLED` / `CHAT_GAMES_NUDGES_ENABLED` (render.yaml)       | With no stored flag |
| ----------------- | ---------------------------------------------------------------------- | ------------------- |
| Development, test | `false` default; tests and the e2e stack set `CHAT_GAMES_ENABLED=true` | Off unless set      |
| Production        | `false` / `false`                                                      | Off for everyone    |

Once a flag is stored it decides and the env value is ignored. While `chat.games.v1` is off every game route and
socket event answers `FEATURE_DISABLED`, the apps hide the game button, bar and settings, and an existing game card is
still shown as a plain card.

Tunable limits (env, defaults): `CHAT_GAMES_INVITE_TTL_HOURS` 24, `CHAT_GAMES_INVITES_PER_DAY` 6 (per conversation),
`CHAT_GAMES_ACTIONS_PER_MINUTE` 60 (per person), `CHAT_GAMES_IDLE_HOURS` 72 (an untouched game ends),
`CHAT_GAMES_INACTIVE_DAYS` 5 (a quiet chat may get one suggestion), `CHAT_GAMES_NUDGES_PER_USER_PER_DAY` 2.

## Before turning it on (owner checklist)

1. **Hindi and Hinglish decks:** 718 prompts per language are seeded and marked for native-speaker review. Have a native
   speaker read them (Admin → "Chat games: decks"), and retire or edit what is off. Edits go through the deck linter.
2. **Legal drafts:** a lawyer reviews `docs/legal/privacy-notice-games-draft.md` and
   `docs/legal/community-guidelines-games-draft.md`. `PRIVACY_NOTICE_VERSION` is **not** changed by Phase 22; bump it only
   if the lawyer says a global re-acceptance is needed.
3. **Campus Edition:** the 18 campus templates per game are generic; college-specific prompts are added in Admin → decks
   with the college id. Two people see Campus prompts only when they are in the same college.
4. **Allowlist first:** Admin console → **Flags** → `chat.games.v1` → enabled, with one rule
   `{ "type": "users", "publicIds": ["<id1>", "<id2>"] }` (up to 500). Saving is audited. Watch Grafana (**Vouch — Chat
   games**) and the report alert while the allowlist plays. Widen only after the owner approves.
5. Turn **`chat.games.nudges`** on separately, later, once the games themselves look healthy.

## Kill switch

Admin console → **Flags** → `chat.games.v1` → **off**. Within 30 s every game route answers `FEATURE_DISABLED`, the apps
hide the controls, and no new game can start. Games that were open stay in the database and **end by themselves**: the
sweeper (`chat.gamesSweep`, every 5 minutes) ends idle games after `CHAT_GAMES_IDLE_HOURS` and lapses open invites, and
each ended game's hidden state (a 20 Questions secret, quiz answers, the Two Truths lie) is emptied. To end every open
game at once and empty their hidden state:

```sql
UPDATE chat.games SET status = 'ended', ended_reason = 'ended', ended_at = now(), hidden = '{}'::jsonb
 WHERE status IN ('invited', 'active');
```

To stop only the suggestions, turn `chat.games.nudges` off.

## A bad prompt (someone reports a card, or the skip rate is high)

1. Admin → **Chat games: decks (often skipped first)**: the list is sorted by skip rate. Find the prompt by its text.
2. **Retire this prompt** (one click, audited). It stops being served within 15 seconds, mid-game included (a prompt
   already shown in a round stays on that card).
3. To fix instead of retire, use **Edit (new version)**: the **deck linter must pass** (no photos, meetings, places,
   contact details, money, sexual or dangerous content, in English, Hindi and Hinglish). A rejected prompt is not stored.
4. A seeded prompt that you retire stays retired: the seeder never un-retires it.

## Reports on game cards

Every game card has **Report**. It opens the chat's normal report dialog with the card among the evidence (the report
includes the last 20 messages, which include the game cards). Treat it like any chat report
(`docs/runbooks/incident.md` for urgent threats). Grafana alert **Chat game reports spiking** (more than 5 reports an
hour for 30 minutes, with a game card in the evidence) means a prompt or a pattern is going wrong: open the deck list,
sort by skip rate, retire the offender, and look at the flags below.

## Pressure and flags

If a free-text answer pressures the other person (sexual requests, "prove it", repeated "answer me"), the **recipient**
sees a gentle tip ("you can always skip or end"); the sender sees nothing. A **second** pressure message from the same
person in the same game raises a `game_pressure` flag in the normal chat-flag queue (Admin → chat flags). Free text is
also scanned like any chat message (`message.flagged`), and the chat filters (links, length, identity, blocklists) apply.

## A hidden-state leak (the most serious game bug)

Hidden state is the 20 Questions secret, the quiz picks before the reveal, the Two Truths lie and the Emoji Movie answer.
It is stored in `chat.games.hidden` and only `viewOf` shows each player their own half. If anyone reports seeing the
other person's hidden value: 1) turn `chat.games.v1` off, 2) run the SQL above, 3) open an incident
(`docs/runbooks/incident.md`), 4) check `apps/api/test/modules/chat/games.integration.test.js` (hidden-state tests) and
`games-engine.test.js` against the report, fix and add a test before turning it back on.

## Nudges

With `chat.games.nudges` on, the hourly `chat.gameNudges` job posts **one** neutral card ("Quiet for a bit? A quick game
is one tap away") to a new match with no messages after 24 hours, or a chat quiet for `CHAT_GAMES_INACTIVE_DAYS`. At most
one per conversation per week and `CHAT_GAMES_NUDGES_PER_USER_PER_DAY` per person; either person turning off **Game
suggestions** stops them. The push (if any) is the notifications module's call: it respects preferences and quiet hours
and never carries a name or text.

## Data and retention

`chat.games` rows follow the conversation: purged with the closed conversation (30 days after closing) and at once on
account deletion. `chat.game_nudges` is purged with them. Prompts (`chat.game_prompts`) are the product's own content and
carry only counters (shown, skipped), never a person. Game text appears in no log, metric label, event or push payload
(a test checks the logger calls).

## Metrics and alerts

Dashboard **Vouch — Chat games**: games started per hour by game, ended by reason, ended early (ended, closed, expired),
invite accept rate, skips, open games and reports with a game card in the evidence. Metrics: `vouch_chat_games_started_total`,
`vouch_chat_games_ended_total{game,reason}`, `vouch_chat_game_invites_total`, `vouch_chat_game_skips_total`,
`vouch_chat_games_open{game,status}`, `vouch_chat_game_reports_total`. No label carries a person or text.
Alert: `vouch-chat-game-reports` (more than 5 an hour for 30 minutes).

<a id="vouch-chat-game-reports"></a>
