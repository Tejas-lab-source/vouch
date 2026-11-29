# 0035 — Warnings, verification requests, appeals and the conversation download

- Status: Accepted (owner, Phase 15A Start Plan and section 9, answers 3 and 4)
- Phase: 15A, Stage 4

## Decision

### Warnings

- `warn` on a report stores a warning (`safety.warnings`) and emits `user.warned.v1`.
  Notifications pushes "A note from Vouch safety", with no reason on the lock screen.
- The app shows the reason in a banner until the user acknowledges it
  (`GET /v1/me/warnings`, `POST /v1/me/warnings/{id}/ack`).
- Wrongful-report warnings (ADR 0033) use the same path.

### Verification requests

- `request_verification` on a report opens one request per user, due in
  `REQUEST_VERIFICATION_DAYS` (10).
- The profile is hidden with the reason `verification_request`, and a push goes out.
- The student first gives the biometric consent, recorded separately
  (`POST /v1/me/consents/biometric`, purpose `biometric`). They then take the same short live
  face check as Path 2, matched against their main profile photo. No phone step is needed.
- Passing closes the request and lifts only that hide reason. The best frame is kept sealed,
  and deleted within `PENDING_FRAME_MAX_DAYS` (30) like every other frame (owner answer 3).
- A request past its deadline expires. The profile stays hidden for a moderator.

### Appeals

- A banned account that proves its email at sign-in gets `ACCOUNT_BANNED` with an
  **appeal-only token** (30 minutes, `APPEAL_TOKEN_TTL_MINUTES`). Only its hash is stored.
- The token works only on `POST /v1/appeals` and `POST /v1/appeals/status`. It is never a
  session, and clients keep it in memory only.
- One appeal per ban (`APPEAL_EXISTS`). A moderator upholds it, or overturns it, which lifts
  the ban.
- Lifting a ban (an overturned appeal or an expiry) deletes the face templates kept for ban
  evasion (owner answer 4).
- Appeals are moderation records, kept with the ban.

### Conversation download (victim help)

- `GET /v1/me/conversations/{id}/export` returns a member's own conversation as text, also
  after it was closed. Disabled messages are left out.
- The victim help screen (web and mobile, English and Hindi, Hindi marked for review) shows:
  - 1930 and cybercrime.gov.in
  - "don't pay, don't delete the chat, take screenshots, block and report"
  - the download

### Screenshots

- Mobile blocks screenshots and recordings on chat, profile (deck) and photo screens with
  `expo-screen-capture` (FLAG_SECURE on Android). iOS cannot block a screenshot; recordings
  and the app switcher are hidden.
- The web shows the owner's warning text in the chat.

## Consequences

- Tests: `safety-cases.integration.test.js` (warning and push, request to face check to
  visible, the appeal lifecycle, the download), `features-core/test/safety.test.js`,
  `web/test/App.test.jsx` (help in English and Hindi, appeal without a token) and the i18n
  and domain tests.
