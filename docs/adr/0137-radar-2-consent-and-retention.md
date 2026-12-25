# ADR 0137: Radar 2.0 — consent text and retention

Status: accepted — owner approved (Phase 29 Start Plan, D9, 2026-12-25). Amends ADR 0070.

## Decision

- **New consent version** `RADAR_CONSENT_VERSION = 2026-12-radar-draft-2`; everyone who used
  Radar consents again. The text says: your position is sent about every minute while Radar is
  on, including when the app is closed; it is rounded to an area of about 150 m and the exact
  point is thrown away; Radar switches off by itself after 12 hours; others see a rough distance
  band, never a place; the map shows only how busy named campus areas are; how to turn it off.
- **Retention unchanged for positions:** none stored. Live presence lives in Redis for at most
  the presence TTL after the last position. `enabled_at` is erased with the settings on consent
  withdrawal and account deletion. Radar passes: 180 days (ADR 0136).
- **Legal:** `docs/legal/privacy-notice-radar-draft.md` is updated and stays a draft; `radar.v1`
  stays off in production until the lawyer has reviewed both texts.
