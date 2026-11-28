# 0031 — Single login and live revocation

- Status: Accepted (owner, Phase 15A Start Plan and approval of 2026-11-28). Amends ADR 0017
  (socket gateway) and ADR 0026 (session checks), and extends ADR 0011 (token strategy).
- Phase: 15A, Stage 1

## Context

An access token is a 15-minute JWT. Until Phase 14 a revoked session kept working on every
non-sensitive route, and an open socket kept working, until the token expired. The owner's
rules for Phase 15A:

- one live sign-in per account across web and mobile (`SESSIONS_MAX`, default 1)
- a new sign-in ends the old one at once: every route and the socket, within a second
- the old device is told why: "You were logged out because your account was used on another
  device."
- a sign-in on a new device sends an email (with a "this wasn't me" link) and a push

## Decision

### Live checks on every authenticated request and socket event

`platform/session-liveness.js` answers "is this session live?" for every user request (the
auth hook) and for the socket handshake, every client event and `auth.refresh`:

1. **Revocation marker** `identity:revoked:fam:{familyId}` → reason. Written by identity right
   after a revocation commits, with a 20-minute TTL (longer than any access token signed before
   it). Checked first, so a revocation takes effect at once on every process.
2. **Live cache** `identity:live:{sessionId}` → `1`, kept `SESSION_REVOCATION_CACHE_SECONDS`
   (60). Only positive answers are cached; a marker always beats it.
3. **Postgres fallback:** `identity.sessionLiveness(sessionId, userId)` (the same family-aware
   rule as Phase 14's `isLive`). When Redis is down, Postgres answers every check: slower,
   never wrong.

Access tokens now carry `fid` (the refresh-token family). Older tokens without it skip the
marker and go to the cache or Postgres, so they are still refused within the cache time.

A dead session answers `SIGNED_IN_ELSEWHERE` (401) when the reason is a sign-in elsewhere, and
`UNAUTHENTICATED` otherwise. Admin tokens are unchanged (ADR 0026 already checks them).

### Recording why

`identity.auth_sessions.revoked_reason`: `rotated`, `signed_out`, `signed_in_elsewhere`,
`device_removed`, `reuse_detected`, `banned`, `deleted`, `security`. Every revoke store method
takes a reason and returns the family ids it revoked. A refresh with a token ended by a sign-in
elsewhere answers `SIGNED_IN_ELSEWHERE` instead of `REFRESH_TOKEN_INVALID`.

### Single login

`verify-otp` (login and sign-up) goes through `application/sign-in.js`:

1. Find the device by `installId` (sent by the client, stored only as
   `HMAC(EMAIL_HMAC_SECRET, "install:" ‖ userId ‖ installId)` in `devices.install_hash`), or
   register a new one.
2. Start a session, then revoke every other live family beyond `SESSIONS_MAX` (the new
   family is always kept) with reason `signed_in_elsewhere`.
3. Emit `user.signed_in.v1` (no IP, location or email) and, for a returning user on a new
   device, store a single-use "this wasn't me" token (hash only, 24 h).

After commit: write the markers, kick the sockets, send the email.

### Kicking sockets

Every socket joins the room `fam:{familyId}`. Identity calls the emitter's
`revokeFamilies(familyIds, reason)` after commit: each socket in those rooms gets
`auth.revoked { reason }` and is disconnected. The client ends its session with the reason
and does not reconnect. A socket that misses the kick (a gateway restart) is still refused
on its next event and on reconnect.

**Deviation from the Start Plan:** the plan named a `session.revoked.v1` event. It was not
needed: identity owns the revocation and the emitter is a platform service, so identity
kicks directly after commit. One fewer event, one fewer hop, the same guarantee.

**Bans:** the ban consumer runs inside the inbox transaction and has no after-commit hook, so
it writes the markers and kicks from inside it. If that transaction rolls back, the inbox
retries and revokes again; an early marker can only refuse a session that is about to be
revoked anyway.

### Login alerts and "this wasn't me"

- **Email** (identity's `EmailProvider.sendLoginAlert`): the platform and time only, and a
  link `WEB_APP_URL/security/not-me#token=…`. The token is in the fragment, so it never
  reaches a server log. The address is the one the user just typed: no decryption needed.
- **Push** (notifications consumes `user.signed_in.v1` with `newDevice`): "New sign-in" with no
  device or place. Security notices ignore preferences and quiet hours.
- **`POST /v1/auth/security/not-me`** (public, rate limited per IP): an unknown, used or expired
  token answers `SECURITY_LINK_INVALID`; a good one revokes every session (`security`), marks
  `users.security_reverify_at` and is spent.
- `LOGIN_ALERTS=false` turns both off.

### Changed Phase 14 behaviour

- A signed-out session's unexpired access token is now refused on **every** route, not only
  sensitive ones.
- Deleting an account signs out at once, so repeating `DELETE /v1/me` with the same token
  answers 401 instead of the first result. The deletion still happens exactly once.

## Consequences

- One Redis `MGET` per authenticated request (two keys); a Postgres query at most once per
  session per minute, or on every request while Redis is down.
- Sign-in on a second device signs the first out; `SESSIONS_MAX=2` and up allows more.
- Test helpers that sign tokens for invented sessions must create a real session row
  (`liveSessionId`).
- Tests: `test/platform/session-liveness.test.js`, `test/modules/identity/use-cases.test.js`
  ("single login …"), `test/modules/phase15a/single-login.integration.test.js` (socket kicked
  within a second, `SIGNED_IN_ELSEWHERE`, push), `test/modules/phase14/sessions.integration.test.js`.
