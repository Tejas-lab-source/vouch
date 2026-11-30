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

Revised by the owner on 2026-11-30, before the phase was approved. **Profile photos never have to
match the face, and photos without a face are allowed.** So a requested check is never compared
with the profile photos.

- `request_verification` on a report opens one request per user, due in
  `REQUEST_VERIFICATION_DAYS` (10).
- The profile is hidden with the reason `verification_request`, and a push goes out.
- The student first gives the biometric consent, recorded separately
  (`POST /v1/me/consents/biometric`, purpose `biometric`). They then take the same short live
  face check as Path 2. No phone step is needed, and no profile photo is required.
- **Path 2 accounts** (signed up with a student ID, with a sealed reference photo):
  - The live check is compared (`CompareFaces`) with the stored reference photo, the photo a
    moderator already checked against the ID.
  - A pass closes the request (`passed`, `match_path = 'path2'`) and lifts only that hide
    reason.
  - The reference photo cannot be replaced while a request is open.
- **Path 1 accounts** (and any account without a reference photo):
  - No automatic comparison is made.
  - A passed liveness check moves the request to `in_review`. The sealed best frame waits for a
    moderator, and the profile stays hidden.
  - In the "Face check requests" panel the moderator opens the frame (decrypted, logged in
    `platform.pii_access_log` and the audit log) next to the profile photos.
  - They pass or fail it by eye, with a written note
    (`POST /v1/admin/verification-requests/{id}/decision`).
  - A missing face in the profile photos is never a reason to fail.
  - Pass lifts the hide. Fail keeps it, and the moderator can then act on the report.
  - The frame is deleted at the decision.
- A failed liveness check (a spoof) never reaches the moderator; the student can try again
  within the daily attempts.
- A request past its deadline expires while `open`; one `in_review` waits for the moderator.
- A frame not decided within `PENDING_FRAME_MAX_DAYS` (30) is deleted like every other frame
  (owner answer 3).
- If the face search matched an account with an active ban, the request is marked "possible ban
  evasion". Passing it needs the same explicit, written override as a sign-up (ADR 0032).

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
  - "don't pay, don't delete the chat, save evidence, block and report"
  - the download
- Evidence (owner, decision 30): screenshot protection stays. Instead of "take screenshots",
  the guidance says "Save evidence: use Download this chat (in the report screen or the chat
  menu)".
  - "Download this chat" is in the chat menu before any report, and in the report dialog.
  - On the victim help screen it downloads that chat, or a chat chosen from a list.

### Screenshots

- **Android:** screenshots and recordings are blocked on chat, profile (deck) and photo
  screens with `expo-screen-capture` (FLAG_SECURE).
- **iOS:** a screenshot cannot be blocked; recordings and the app switcher are hidden.
  - On the same three screens, expo-screen-capture's screenshot listener shows the person who
    took it: "Sharing someone's photos or chats without consent can be illegal and may get
    your account banned."
  - It is shown once per visit of the screen. Each focus is a new visit.
  - Owner rule: the other person is **not** told. Nothing is sent to the server.
  - The logic is `useScreenshotWarning` in features-core; the mobile wrapper is
    `shared/lib/screen-capture.js`, with `ScreenshotWarning`.
- The web shows the owner's warning text in the chat.

## Consequences

- Tests:
  - `safety-cases.integration.test.js`: the warning and push; Path 1 requests (no comparison,
    passed and failed by a moderator, photos without a face, a ban-evasion override); the
    appeal lifecycle; the download.
  - `path2.integration.test.js`: a Path 2 request is matched against the reference photo
    only.
  - `features-core/test/screenshot.test.jsx` and `mobile/test/screenshot.test.js`: the iOS
    warning.
  - `features-core/test/safety.test.js`,
    `web/test/App.test.jsx` (help in English and Hindi, appeal without a token) and the i18n
    and domain tests.
