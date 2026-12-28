# ADR 0143: Phone + face sign-up — privacy notice, claims and logging

Status: accepted — Phase 30 (correction A4, privacy requirements; 2026-12-28). Decisions taken
without the owner under the Phase 30 non-stop rule are recorded in the completion report.

## Decision

- **Notice:** the text for the new route is a draft, `docs/legal/privacy-notice-face-signup-draft.md`
  ("2026-12-draft-5"), pending lawyer review. `PRIVACY_NOTICE_VERSION` stays `2026-12-draft-4`
  so nobody is asked to accept unreviewed text; the version, the in-app notice (en + hi) and the
  store labels change together after legal sign-off, before the flag goes on.
- **Short notice** before the phone is collected, with a link to the full notice.
- **Claims:** `docs/legal/verified-students-claims.md` lists every claim that becomes false and its
  replacement (en + hi). Applying them is a launch blocker; until then the texts are true.
- **Logging:** Phase 30 code logs only ids and errors. The logger also redacts `phone`,
  `signupTicket`, `ticket`, device ids, face images and scores (defence in depth, tested). Error
  reports drop request bodies and query strings. The development SMS adapter prints codes and is
  refused in production.
