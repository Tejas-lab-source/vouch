# ADR 0132: Radar 2.0 — persistent presence replaces timed sessions

Status: accepted — owner approved (Phase 29 Start Plan, D3, D4, 2026-12-25). Supersedes the
session parts of ADR 0065.

## Context

Radar v1 (Phase 18) put a person on Radar only for a timed session (60 minutes by default, at
most 120) started from the Radar screen. Radar 2.0 keeps a student discoverable while Radar is
switched on, including when the app is closed, as long as the phone keeps sending positions.

## Decision

- **Two states.** _Radar ON_ (durable, in Postgres: `radar.settings.enabled_at`, the time the
  person switched it on; `NULL` is off) and _live presence_ (temporary, in Redis, as in ADR
  0065). Turning Radar on writes `enabled_at` and creates the live entry; every accepted
  position refreshes it.
- **Presence expires when the phone goes quiet.** The live entry's expiry is
  `last accepted position + RADAR_PRESENCE_TTL_SECONDS` (default 900, D4). The existing
  `radar:exp:{cluster}` sorted set holds that expiry, so the read path and the minute sweeper
  drop a stale person exactly as they dropped an ended session. A person is shown as active
  `now` for `RADAR_ACTIVE_NOW_SECONDS` (default 180) after their last position, then
  `recently`.
- **Radar ON has a ceiling.** Radar switches itself off `RADAR_ON_MAX_HOURS` (default 12, D3)
  after it was switched on; one tap renews it. At the ceiling `enabled_at` is cleared and the
  live entry removed.
- **OFF is immediate and durable.** Turning Radar off clears `enabled_at` and removes the GEO
  member, the expiry entry, the session record and the cached search results in one Redis
  `MULTI`, before answering. If Redis fails the call fails (the client retries and keeps
  showing "turning off"); `enabled_at` is cleared first, so a position that arrives later is
  refused even if Redis briefly kept the entry.
- **A position needs Radar ON.** A position from a person whose `enabled_at` is empty (turned off
  elsewhere, restricted, banned, consent withdrawn, deleted, past the ceiling) is answered with
  `RADAR_NOT_ACTIVE`, which tells the background task to stop itself.
- **Endpoints, additive.** `PUT /v1/radar/presence` (on), `DELETE /v1/radar/presence` (off),
  `GET /v1/radar/presence` (own status), and the existing `POST /v1/radar/position`. The v1
  session endpoints stay, mapped onto presence, until no client uses them.

## Consequences

- One Redis key per person on Radar, as before; the expiry is shorter, so the sweeper removes
  more members per minute (proportional to expired members only).
- The consent text changes (ADR 0137): Radar is no longer "60 minutes, ends by itself".
