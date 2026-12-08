# ADR 0110: Event safety features (Phase 23)

Status: accepted — pending owner review (written under the Phase 23 single-run approval, 2026-12-07).

## Decision

- **Share my plan:** the event page builds a share text (name, time, area, city; never the exact address) for the device share sheet; the API also stores up to one optional in-app trusted contact per user (a name and an encrypted phone or e-mail; deleted with the account).
- **Emergency information:** numbers come from `EVENTS_EMERGENCY_NUMBERS` (config, comma-separated `label:number`), returned in the event detail; nothing is hard-coded in clients.
- **Reports:** report event (safety content report, target type `event`), report host and report attendee (user report, context `event`), allowed before, during and after the event, weighted by reporter standing like other reports.
- **Safety tips:** shown before the first join request of a high-risk event (meet in groups, tell a friend, do not share drinks, leave if uncomfortable); acceptance is recorded per event request.
- **Auto-pause:** `EVENTS_PAUSE_UPHELD_REPORTS` (default 2) upheld reports on a host's events inside `EVENTS_PAUSE_WINDOW_DAYS`, or an average rating below `EVENTS_PAUSE_MIN_RATING` over at least `EVENTS_PAUSE_MIN_RATINGS` ratings, or any "felt unsafe" count above the threshold, restricts the host (`events_host`, source `auto`, review pending).
