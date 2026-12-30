# ADR 0145: Face sign-up production readiness (no phone)

Status: accepted — Phase 32 (owner, 2026-12-30: "Approved: Phase 32: make face sign-up production
ready for everyone (email OTP + photo + live face check, no phone)"). Decisions taken without the
owner under the non-stop rule are listed in `docs/PROGRESS.md` (Phase 32 run).

## Context

Phases 30–31 built face sign-up (no phone on the free plan), switched off. Going live needed: the
web Content-Security-Policy and Permissions-Policy blocked the camera and the AWS liveness
component; nothing capped AWS spend service-wide; public wording said "only verified students";
the privacy notice did not describe the face route; several failure modes showed a generic error;
a Render Blueprint sync could reset dashboard settings; and the deploy workflow failed when staging
was not set up.

## Decision

1. **Headers (web only):** `camera=(self)`; connect-src adds exactly the liveness CDN and the
   region's streaming WebSocket (from the installed Amplify liveness code); script-src adds
   `'wasm-unsafe-eval'`. No wildcards, no `'unsafe-eval'`. Admin and landing unchanged.
2. **Cost cap:** `FACE_DAILY_CAP` in Redis per UTC day, seeded from Postgres, taken before AWS,
   fail closed, shared by every entry point; `FACE_CHECKS_PAUSED` (503) and an alert.
3. **Wording and notice:** flag-neutral public wording; notice `2026-12-draft-5` describes the face
   route; face sign-up is available only while `PRIVACY_NOTICE_VERSION` is in
   `FACE_SIGNUP_NOTICES` (new block `privacy_notice`). The notice is not the default, so merging
   asks nobody to re-accept.
4. **Reliability:** each failure has its own message; unsupported browsers are told before a
   session is spent; an open check is closed as `abandoned` after 30 minutes (not an attempt);
   the frame key is reserved on the check before the frame is written.
5. **Render:** face settings are `sync: false`; production treats a missing provider setting as
   `off`.
6. **Deploy workflow:** each job checks its environment and skips cleanly; production requires
   staging's `deployed` output.

## Consequences

- Turning face sign-up on is a settings sequence (`docs/runbooks/face-signup.md`) plus the lawyer's
  approval of the notice and a native speaker's review of the Hindi; no code change.
- Not tested with real AWS or real devices in this phase (see the Phase 32 report).
- `render.yaml` (paid plans) still has fixed values for face settings; it is not in use.
