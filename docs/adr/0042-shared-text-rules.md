# 0042 — Shared text rules and the feed profile

- Status: Accepted (owner, Phase 15B Start Plan and approval of 2026-11-30)
- Phase: 15B, Stage 0

## Context

The chat-scanning rules (ADR 0034) and the link rule (Phase 9) lived in the chat module's
domain. Club posts need the same scanning, plus stricter link rules.

## Decision

- **The move:** the rules move unchanged to `packages/domain/src/text-safety.js` (import
  `@vouch/domain/text-safety`). This covers `SCAN_RULES`, `scanMessage`, `countLinks` and
  `linkRule`.
  - Chat's `domain/scan-rules.js` and `domain/messages.js` re-export them.
  - Chat code, rule ids, versions, precision history and tests are unchanged.
  - It is a separate entry point, so client bundles never include it.
- **The feed profile,** `checkFeedText(text, { shorteners, blockedTerms })`:
  - **Links:** at most 2; `https://` only (`http://`, `www.` and bare domains fail); no URL
    shorteners (a list in code plus `FEED_SHORTENER_HOSTS`, matched as a host or parent
    domain). Each link is returned with its host, so clients show the domain. A broken rule
    refuses the text (`LINK_NOT_ALLOWED`).
  - **Review:** the scanning rules and a versioned blocked-terms list (alcohol, gambling,
    political campaigning, paid promotion and money schemes; plus `FEED_BLOCKED_TERMS`, whole
    words). A match sends the post to a moderator. It never publishes automatically and never
    silently edits.
- **Language:** English plus common Indian payment and romanised words, as for chat.
  Devanagari is not scanned (recorded for later).
- **Regexes:** no nested quantifiers; a test keeps long input under 200 ms.
- **Packaging:** the API image now includes `packages/domain` (Dockerfile).

## Consequences

- One rule set for chat and the feed. A rule change is a new version, measured in both.
- Tests: `packages/domain/test/text-safety.test.js`; the chat unit tests and
  `phase15a/safety-rules.test.js` pass unchanged.
