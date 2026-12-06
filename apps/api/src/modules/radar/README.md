# radar

- **Purpose:** Vouch Radar (Phase 18, ADRs 0064 to 0071): opt-in, mutual, location-based discovery shown only as distance bands. Stages 2 and 3 (this): the session, the position, the person's settings and private zones, the events that end a session, and `GET /v1/radar/nearby` (bands, crowd rule, read-time eligibility, speed check and hourly cell limit). `wave` and reports follow in Stage 4.
- **Public API (`api.js`):** `endSession(userId)`.
- **Depends on:** identity (consent), profiles (cards, campus cluster), safety (restrictions), discovery (`eligibleAmong`: the read check, preferences and dealbreakers). It reads `matching.active_matches_v` through its own role.
- **Events emitted:** `radar.anomaly.v1` (3 discarded implausible positions in 24 h; no position in it). Safety consumes it and restricts Radar for review.
- **Events consumed:** `user.radar_consent_withdrawn.v1`, `feature.restricted.v1`, `user.banned.v1`, `user.erasure_deferred.v1`, `user.deleted.v1` (each ends the session and removes the person from the live sets; withdrawal and deletion also delete settings and zones).
- **Tables owned:** schema `radar` (`settings`, `private_zones`). No position data in Postgres, ever; live cells are in Redis (`radar:*`, ADR 0065).
- **Job:** `radar.sweep` every minute (removes ended sessions from the GEO sets).
