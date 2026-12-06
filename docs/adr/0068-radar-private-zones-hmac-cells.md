# ADR 0068: Radar private zones are stored as keyed hashes of cells (Phase 18)

Status: accepted (owner, 2026-12-06, "Approved: start Phase 18" with the changes listed under "Owner changes").

## Context

A person may not want to be on Radar at home or in their hostel. The server must hide them there without keeping a list of where those places are.

## Decision

- **A private zone is the cell the person is in when they press "Mark this place as private" and its 8 neighbours** (a 3 by 3 block, about 400 m across). The request carries a position like a ping; the server snaps it to a cell and drops the position at once (ADR 0064).
- **Only keyed hashes are stored:** `radar.private_zones (id, user_id, cell_hashes bytea[9], created_at)`, where each hash is `HMAC-SHA256(RADAR_ZONE_SECRET, cellId)` (32 bytes). The secret is dedicated (not the angle, PII or email secret), set only in the environment, and never in the database. No coordinates, cell ids, labels or place names are stored. Without the secret the hashes cannot be reversed to places, even by someone who reads the database and tries every geohash around a campus.
- **Maximum `RADAR_ZONES_MAX` (5) per person.** `GET /v1/me/radar/private-zones` returns only `{ id, createdAt }` per zone; `DELETE .../{id}` removes one.
- **On every ping:** the cell is hashed and compared with the person's zones (one indexed read; pings are at most one per 5 minutes). On a match the person is **not** added to Radar, any existing entry is removed at once, and the ping answers `status: "hidden_private_zone"` (only the user sees this). Creating a zone while a session is active re-checks the current cell immediately.
- **Not hidden by the zone:** the person's own view. They are told they are hidden; they see no one while hidden (symmetry, ADR 0067).
- **Secret rotation:** rotating `RADAR_ZONE_SECRET` makes old zones stop matching, so a rotation tells people to mark their places again (an in-app prompt, `GET /v1/me/radar-settings` returns `zonesNeedRefresh: true` when no stored hash uses the current key id; each row stores a 1-byte `key_id`). Retired secrets are not kept. This is a documented trade-off: a rotation is rare and safe, a leaked secret is a reason to rotate.
- **Erasure and withdrawal:** zones are deleted on account deletion and on withdrawal of the Radar consent. They are not in a lawful export (ADR 0070).

## Consequences

- Cost of hiding: at most one extra read per ping; zones are cached in Redis for the session (`radar:u` carries a zones-checked flag; invalidated on change).
- Tests: a ping inside a zone and inside each of the 8 neighbours is invisible; a ping 2 cells away is visible; no coordinate, cell id or place text exists in `radar.private_zones` (a column scan); the zone survives restart but vanishes on delete and on consent withdrawal.

## As built (Stage 6)

Status: accepted; where the built code differs from the text above.

- **Generic hidden state.** A ping from inside a private place answers `state: "hidden"`, the same as every other reason (ADR 0065). The app shows one message for all reasons: "You are not being shown right now". It never says "private place", "limit" or "restricted".
- **Zones as built:** the cell and its 8 neighbours, 9 keyed hashes per zone, at most `RADAR_ZONES_MAX` (5), a `key_id` per row and `zonesNeedRefresh` in the settings after a rotation. Creating a zone through the app uses the person's current position once (no address is asked for or stored).
- **Rotation** is described in `docs/runbooks/radar.md`: rotating the zone secret makes people visible at their private places until they mark them again, so it is done with Radar off.
- **Tests:** the 3 by 3 block is invisible, two cells away is visible, nothing but hashes is in the table, the web e2e shows the generic message after marking a zone.
