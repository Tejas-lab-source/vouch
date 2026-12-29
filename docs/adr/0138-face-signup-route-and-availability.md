# ADR 0138: Phone + face sign-up — the route, the flag and one availability check

Status: accepted — owner approved (Phase 30 Start Plan, D1, D2, D8; correction A1; 2026-12-28).

## Context

Students without a college email could only join with a student ID reviewed by a person (Path 2,
ADR 0032). Phase 30 adds a second route: phone, any email, a reference photo and a live check.

## Decision

- **Phone first (D2).** `POST /v1/auth/signup/phone/code` and `/verify` check an Indian mobile
  number by SMS and return a one-time **signup ticket** (random, stored only as a keyed hash,
  `SIGNUP_TICKET_TTL_MINUTES` = 30, bound to the install id). The phone is sealed with the ticket
  and attached to the account only when the ticket is used. A college-domain email used with a
  ticket signs in on the college route and the phone is not attached (decision 5).
- **Then any email**, checked by code, then the details (first name, 18+, claimed college,
  graduation year, invite, privacy notice, a **separate biometric consent**). The account is
  created as `pending_review` with `verification_method = 'face'`.
- **One combined check (A1)**, `platform/face-signup.js`: new face sign-ups are available only
  when the flag `auth.face_signup.v1` is on (a stored flag overrides `FACE_SIGNUP_ENABLED`),
  `SMS_PROVIDER` and `FACE_PROVIDER` are not `off`, and `APP_MIN_SUPPORTED_VERSION` ≥ 1.1.0. The
  same function serves the sign-up routes, `/v1/config` (`flags['auth.face_signup.v1']`) and the
  admin status panel, which shows staff each reason it is unavailable. Turning it off stops only
  **new** face sign-ups; existing face accounts keep signing in and using the app.
- **Production guard (D8):** the API refuses to start with `FACE_SIGNUP_ENABLED=true` while SMS
  or FACE is `off`. The env default is `false`; `.env.example` sets it on for local use only.
- **Decision 4:** while face sign-up is available the old ID-first entry is hidden; the ID route
  stays reachable as the upgrade from a face account.
- Rate limits: phone codes per IP and per device per hour; face sessions 10 a day (decision 6).
