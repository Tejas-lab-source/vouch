# ADR 0112: Feed integration, notifications and retention (Phase 23)

Status: accepted — pending owner review (written under the Phase 23 single-run approval, 2026-12-07).

## Decision

- **Feed:** approved upcoming events appear in the main feed (the clubs feed page) as "🎉 Event" cards through `events.feedItems(viewer)`, capped per page (`EVENTS_FEED_PER_PAGE`, default 2), respecting audience, tier flags, blocks, women-only, host restriction and the viewer's "hide events from my feed" setting. A card carries the title, category, area, city, start and badge, never an address.
- **Discovery:** the Events tab (behind `events.v1`) lists by sections (today, this weekend, this week near you) with filters for category, date, area and city, free or paid, women-only and my college only.
- **Notifications** (preferences and quiet hours respected): host gets new join requests (batched) and event approved or rejected; attendees get approved or declined, address available (no address in the text), event changed or cancelled, a reminder two hours before, and a rating prompt after. Push payloads carry no address or note.
- **Retention:** ended events are archived after `EVENTS_ARCHIVE_DAYS`; private addresses are deleted after the event plus `EVENTS_ADDRESS_PURGE_HOURS`; ratings, reports and the address access log are kept per the safety retention; applications and organiser documents per legal retention (`LEGAL_RETENTION_DAYS`). On account deletion upcoming hosted events are cancelled (attendees notified), joins are removed, ratings the user wrote are anonymised, and personal data is erased as in existing flows.
