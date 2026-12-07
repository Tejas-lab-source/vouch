# ADR 0108: Joining and the attendee model (Phase 23)

Status: accepted — pending owner review (written under the Phase 23 single-run approval, 2026-12-07).

## Decision

- **Request to join** creates a `joins` row (`requested`); the host approves or declines, singly or in bulk. **Auto-approve** exists only for low-risk, public-venue events and is a host choice on that event.
- **Capacity** counts approved attendees. When full a request becomes `waitlisted`; on a cancellation the first waitlisted request is promoted (auto-approved for public low-risk auto-approve events, otherwise back to `requested` for the host to decide, which is always the case for private venues).
- **Women-only:** only profiles whose gender is woman can request; the event is not returned as joinable to others (it is returned as not available, never "women only" with a hint to non-women).
- **Eligibility:** either-direction blocks hide the event from the blocked person and block the join (host blocked you: the event is hidden from you); banned and `events_host`-restricted hosts' events are hidden; banned users cannot join; audience `my_college` limits to the host's college, `all` to all colleges and only if the host's college allows it.
- **Attendee list:** the public page shows only "N verified students going". The host and approved attendees see preview cards through `profiles.getCardsFor` (Phase 20 rules); an attendee may "hide me from the list" (still counted, still visible to the host).
- Attendees cancel any time; the host can remove an attendee. Attendance is marked by the host after the event (also marks no-shows, never public).
