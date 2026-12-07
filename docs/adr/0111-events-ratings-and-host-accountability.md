# ADR 0111: Ratings and host accountability (Phase 23)

Status: accepted — pending owner review (written under the Phase 23 single-run approval, 2026-12-07).

## Decision

- Only attendees the host marked as attended can rate, once, from the end of the event for `EVENTS_RATING_DAYS` (default 7). A rating is 1 to 5 stars, optional tags (`well_organised`, `felt_safe`, `felt_unsafe`) and an optional note, moderated like other text (held on failure).
- A `felt_unsafe` tag creates a `rating_flags` row (an immediate admin review item) and counts toward the auto-pause rule.
- Host profiles show the average and the number of events hosted. **Individual ratings are never shown** to anyone but staff.
- The host can mark no-shows; this feeds only the host's own future approval decisions (`no_show` counts shown to admins in the queue), never anything public.
