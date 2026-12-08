# ADR 0103: Events: a new module that reuses the clubs patterns (Phase 23) (Phase 23)

Status: accepted — pending owner review (written under the Phase 23 single-run approval, 2026-12-07).

## Decision

Events is a **new `events` module**, not an extension of `clubs`.

- Clubs is built around club grants and anonymous posters; an event has a host, attendees, a venue, an address that must stay secret and a rating loop. Putting that inside clubs would couple two unrelated lifecycles and grow a module that is already 4000 lines.
- What is reused is the **pattern**, not the code: a host application is an access request (staff queue, decision with reason, audited), event moderation is the post pipeline (automatic checks, then live or held), reports go through safety's content-report pipelines (`safety.contentEvidence`, `safety.contentAction`), the private address uses `platform/pii-crypto.js`, cover images use the media module's purpose and photo review, and text goes through gossip's blocklist and model layers (`gossip.moderateText`, fail closed).
- Dependencies are one-directional: `events` depends on `identity`, `media`, `safety`, `gossip`. `clubs` reads events through `events.feedItems` for feed cards (so `clubs` depends on `events`, never the reverse). Other modules reach events only through its `api.js`.
- Own schema `events`, own role, expand-only migrations, a published view for cross-module reads. Club events (Phase 15B posts that announce an event) are **not** migrated; the Events tab shows them read-only as "club events" through the clubs feed items already available (no new coupling).
- Flags: `events.v1` (low-risk categories), `events.private_venues`, `events.trips`, all off by default and in production (env defaults `EVENTS_ENABLED`, `EVENTS_PRIVATE_VENUES_ENABLED`, `EVENTS_TRIPS_ENABLED`).
