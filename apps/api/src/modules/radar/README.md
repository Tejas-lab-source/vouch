# radar

- **Purpose:** Vouch Radar (Phase 18, ADRs 0064 to 0071): opt-in, mutual, location-based discovery shown only as distance bands. Stage 2 (this): the session, the position, the person's settings and private zones, and the events that end a session. `nearby` and `wave` follow in Stages 3 and 4.
- **Public API (`api.js`):** `endSession(userId)`.
- **Events emitted:** none yet (`radar.anomaly.v1` arrives with the speed check, Stage 3).
- **Events consumed:** `user.radar_consent_withdrawn.v1`, `feature.restricted.v1`, `user.banned.v1`, `user.erasure_deferred.v1`, `user.deleted.v1` (each ends the session and removes the person from the live sets; withdrawal and deletion also delete settings and zones).
- **Tables owned:** schema `radar` (`settings`, `private_zones`). No position data in Postgres, ever; live cells are in Redis (`radar:*`, ADR 0065).
- **Job:** `radar.sweep` every minute (removes ended sessions from the GEO sets).
