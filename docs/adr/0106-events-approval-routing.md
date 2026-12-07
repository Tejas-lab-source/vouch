# ADR 0106: Per-event approval routing (Phase 23)

Status: accepted — pending owner review (written under the Phase 23 single-run approval, 2026-12-07).

## Decision

One pure function, `routeEvent({ tier, hostType, eventsDecided, flags })`, decides what happens to a new or edited event after the automatic checks pass:

- `unavailable` when the tier's flag is off;
- `admin` for every `private_venue` and `trip` event, and for any event of a host still in probation (fewer than 3 approved events);
- `auto_live` otherwise (low-risk, non-probation).

Automatic checks (blocklist and model on every text field, contact-detail and payment-detail block, image review) run first and **fail closed**: a provider error holds the event for a moderator (`pending_moderation`) instead of publishing. A failed rule (contact details, links, UPI) is a validation error shown to the host and never reaches a queue. The admin queue shows tier, host history and ratings, and offers approve, reject (reason) and request changes, all audited. An approved event that is edited returns through the same route; **significant changes** (date, venue, cost) also notify approved attendees.
