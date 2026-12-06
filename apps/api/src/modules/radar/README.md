# radar

- **Purpose:** Vouch Radar (Phase 18, ADRs 0064 to 0071): opt-in, mutual, location-based discovery shown only as distance bands. Stages 2 and 3 (this): the session, the position, the person's settings and private zones, the events that end a session, and `GET /v1/radar/nearby` (bands, crowd rule, read-time eligibility, speed check, a keyed offset before banding, and hourly (4) and daily (16) distinct-cell limits with a shadow freeze). `wave` and reports follow in Stage 4.
- **Public API (`api.js`):** `endSession(userId)`.
- **Depends on:** identity (consent), profiles (cards, campus cluster), safety (restrictions), discovery (`eligibleAmong`: the read check, preferences and dealbreakers). It reads `matching.active_matches_v` through its own role.
- **Events emitted:** `radar.anomaly.v1` (3 discarded implausible positions in 24 h; no position in it). Safety consumes it and restricts Radar for review.
- **Events consumed:** `user.radar_consent_withdrawn.v1`, `feature.restricted.v1`, `user.banned.v1`, `user.erasure_deferred.v1`, `user.deleted.v1` (each ends the session and removes the person from the live sets; withdrawal and deletion also delete settings and zones).
- **Tables owned:** schema `radar` (`settings`, `private_zones`). No position data in Postgres, ever; live cells are in Redis (`radar:*`, ADR 0065).
- **Job:** `radar.sweep` every minute (removes ended sessions from the GEO sets).

## Stage 3b (trilateration fix)

- `RADAR_OFFSET_M` (150): each target's cell centre is shifted by an HMAC(target, true cell, ISO week) offset before banding; same for every viewer and session (`adapters/crypto.js` `offset`, `domain/cell.js` `displace`, `isoWeek`).
- `RADAR_MAX_CELLS_PER_HOUR` (4) and `RADAR_MAX_CELLS_PER_DAY` (16): fixed windows from the first cell, keyed by person, so a session restart does not reset them. Exceeding either triggers a shadow freeze (hidden from others; own view stays on the last accepted cell, state `visible`).
- Swipe rule in `discovery.eligibleAmong`: excluded if the viewer swiped on the target (either way) or the target passed the viewer; a target who only liked the viewer stays visible (a wave back matches).
- **Client requirement (Stage 5):** after the visibility choice the consent flow offers a skippable "Mark where you live as a private zone".
