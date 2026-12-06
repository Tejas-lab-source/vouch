# ADR 0070: Location data: consent, retention, export, lawful scope, logging (Phase 18)

Status: accepted (owner, 2026-12-06, "Approved: start Phase 18" with the changes listed under "Owner changes").

## Context

Radar is the first feature that handles a person's position. Today Vouch holds no coordinates at all (only city names and a text venue on club posts).

## Decision

**What is collected and kept**

| Data                                                               | Where                                                             | How long                                                                                        |
| ------------------------------------------------------------------ | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Raw latitude, longitude and accuracy                               | nowhere                                                           | read in one function, snapped to a cell, dropped; never stored, logged, sent or put in an event |
| The centre of the person's current cell, plus session id and times | Redis only (ADR 0065)                                             | until the session ends or is stopped, at most `RADAR_SESSION_MAX_MINUTES` (120) plus one sweep  |
| Settings (visibility, session length)                              | `radar.settings` (`visibility` is empty until the person chooses) | until account deletion or consent withdrawal                                                    |
| Private zones (keyed cell hashes)                                  | `radar.private_zones`                                             | until deleted, account deletion or consent withdrawal                                           |
| Counts and latencies                                               | metrics                                                           | no location, no user ids in labels                                                              |
| Restrictions                                                       | safety (ADR 0069)                                                 | 1 year after lifted                                                                             |

**Consent.** A new purpose `radar` in `identity.consents.purposes` (a separate, recorded consent, like `biometric`, ADR 0032). **The consent record stores the version of the Radar consent text** the person saw: `identity.consents` gains a nullable column `text_version` (expand-only), set to `RADAR_CONSENT_VERSION` (a contract constant, first value `2026-12-radar-draft-1`). The client sends the version it showed; the server refuses a different one. A new version of the text asks for consent again (only for Radar). **The first-use screen requires an explicit visibility choice** between "Only my matches" and "All students" before Radar can start; nothing is pre-selected. Routes `POST` and `DELETE /v1/me/consents/radar`; `GET /v1/me/radar-settings` says whether it is given and which text version. `POST /v1/radar/session` is refused with `CONSENT_REQUIRED` without it. The first-use screen says: what is collected (your position, once every few minutes, only while Radar is on), that it is rounded to an area of about 150 m on our server and the exact position is thrown away, who sees you (your setting), the session length (60 minutes, at most 120) and that it ends by itself, that nothing is kept after it ends, private zones, how to hide at once, and how to withdraw.

**Withdrawal** = Radar off and data deleted: identity emits `user.radar_consent_withdrawn.v1`; radar ends the session, removes the Redis entry, deletes `radar.private_zones` and `radar.settings`. Positions need no deletion because none are stored.

**Privacy notice.** A draft addition (`docs/legal/privacy-notice-radar-draft.md`) is marked "for lawyer review, not final". **`PRIVACY_NOTICE_VERSION` is not changed in this phase**: changing it makes every existing user accept the notice again at next sign-in (`identity.acceptNotice`), and the owner has decided the lawyer decides notice changes. The Radar consent is stand-alone and records the current notice version. The flag `radar.v1` stays off in production, **including in the Phase 15 beta launch**, until the owner confirms the lawyer's review.

**Erasure** (`user.deleted.v1`, with the same 24-hour deletion-task rule): delete settings, zones and the Redis entry; restrictions follow ADR 0069.

**Export** (`GET /v1/me/export`): radar settings, the consent record, and the **number** of private zones. There is no position to export.

**Lawful requests** (ADR 0036): live positions and cell hashes are **excluded from the lawful export scope**. There are no stored positions to disclose. Vouch therefore cannot answer "where was this user". This is on purpose (data minimisation) and is listed as a question for the lawyer (does any rule require retaining location?).

**Logging and error reporting**

- pino `REDACT_PATHS` gets `*.lat`, `*.lng`, `*.latitude`, `*.longitude`, `*.accuracy`, `*.cell`, `*.position`, `*.location`.
- API Sentry gets a `beforeSend` that deletes `request.data`, `request.query_string` and any `extra` or `contexts` key with those names (today the API init has none; the clients already scrub through `@vouch/features-core`). Clients also scrub those keys, and the mobile and web code never put a position in a breadcrumb.
- No position in OpenTelemetry attributes (the ping body is not recorded; the nearby route has only the band in its query).
- Metrics: counters and latencies only.
- **Test:** a ping with sentinel coordinates goes through the real server; afterwards the test scans the captured logs, a captured Sentry event, every Postgres table, every Redis key and value, the outbox payloads and the metrics output for the sentinel digits (decimal and as a string) and finds nothing.

## Consequences

- The consent screen, the notice draft and the flag gate make Radar launchable only after legal review.
- Open point for the lawyer: DPDP treats location as personal data; precision of about 150 m for the length of a session, with consent and deletion at session end.

## As built (Stage 6)

Status: accepted; where the built code differs from the text above.

- **Settings columns:** only `visibility`; there is no `session_minutes` or `consent_text_version` column on `radar.settings`. The consent text version is on `identity.consents` (the Radar consent, `purposes = ['radar']`), the session length default is a client preference.
- **Logging:** the pino redaction paths, the API Sentry `beforeSend` and the client monitoring scrub (`@vouch/features-core`, now also removing latitude/longitude pairs from messages and request data) are all in place. The position bodies are sent by direct client calls, never through a mutation, query cache or analytics event. The sentinel scan (`radar.integration.test.js`, `invariants.integration.test.js`) checks responses, logs, Redis, Postgres, outbox, audit log and a Sentry event.
- **Privacy notice:** the draft is `docs/legal/privacy-notice-radar-draft.md`, marked "DRAFT — pending lawyer review". `PRIVACY_NOTICE_VERSION` is **not** changed. `radar.v1` stays off in `render.yaml`.
- **Foreground only on mobile:** `expo-location` with the "while using" permission only; `pnpm --filter @vouch/mobile check:location` (run in CI) fails if any always/background location permission or `UIBackgroundModes` location appears in the app config or a native manifest.
