# ADR 0107: Location privacy and delayed address reveal (Phase 23)

Status: accepted — pending owner review (written under the Phase 23 single-run approval, 2026-12-07).

## Decision

- Location is **area and city only** (an admin-managed `localities` list per city); no GPS, no distances, no map. Filters and the "near you" default use the viewer's college city.
- **Public venue:** the full address is a normal field of the event page.
- **Private venue:** the exact address is encrypted with `platform/pii-crypto.js` at write time and stored only as ciphertext; the event row, every list, feed card, push, socket event, log and shared link carry area and city only.
- **Reveal:** `GET /v1/events/{id}/address`, authenticated, returns the address only to the host and **approved attendees**, from `EVENTS_ADDRESS_REVEAL_HOURS` (default 3) before the start until `EVENTS_ADDRESS_AFTER_HOURS` (default 6) after the end. Outside the window the answer is `ADDRESS_NOT_AVAILABLE` with the reveal time (no address). Every successful reveal writes an `address_access_log` row (event, user, time) used by safety investigations.
- The route writes no request or response body to logs (it has none in the request; the response is excluded from the logger serializer and Sentry breadcrumbs). After the window plus `EVENTS_ADDRESS_PURGE_HOURS` the ciphertext is deleted by a job.
- Notifications that say the address is available contain only "The address for <title> is available in the app."
