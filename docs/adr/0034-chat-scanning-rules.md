# 0034 — Chat-scanning rules

- Status: Accepted (owner, Phase 15A section 7: rules versioned in code, with tests and
  per-rule precision in admin)
- Phase: 15A, Stage 4

## Context

Romance scams, sextortion and minors are the main chat harms on a campus app. Machine
classifiers send message text to a third party, and their mistakes are hard to explain.
Simple rules, kept in code and measured, are enough to point moderators at the few messages
that matter.

## Decision

- `chat/domain/scan-rules.js` holds the rules, each with an id, a version and a severity:
  - `money_request@1` (review): an ask plus money words, or a UPI id
  - `sextortion@1` (priority): sharing photos or videos, with a condition
  - `minor_age@1` (priority): "I am 15", "class 10"
  - `threat@1` (priority): a threat of violence
- Patterns are word sets and short anchored regexes with no nested quantifiers. A test checks
  a 4,000-character message scans in well under 200 ms.
- A match **never blocks or changes** the message. After the message is stored, chat emits
  `message.flagged.v1` with that message and the 5 before it, and nothing more.
- Safety stores the flag (`safety.chat_flags`). A priority flag also files a report from the
  system (`via: chat_scan`).
- Moderators confirm (this files a report) or dismiss each flag. `GET /v1/admin/chat-rules`
  gives each rule version's precision (confirmed ÷ decided). A noisy rule gets a new version
  rather than being trusted.
- `CHAT_SCAN=false` turns scanning off.
- Retention:
  - a dismissed flag's messages are cleared after 30 days (the count stays for precision)
  - every decided flag is deleted after a year, like report evidence

In-chat safety tips (`chatSafetyTip` in `@vouch/domain`) run on the device only. They show a
short tip under the other person's message (money, pressure for photos, moving to another
app). Nothing is sent anywhere.

## Consequences

- Moderators see message text only for flagged messages, with 5 messages of context. That is
  the same as a report's evidence.
- Tests: `safety-rules.test.js` (rule hits and misses, no slow regexes) and
  `safety-cases.integration.test.js` (a flag with its context, confirm, and precision).
