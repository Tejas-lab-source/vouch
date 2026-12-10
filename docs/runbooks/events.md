# Runbook — Events (Phase 23)

Events are controlled by three runtime flags, **all off in production** until the owner completes the checklist below:

| Flag                    | What it unlocks                                                  | Default (`render.yaml`)               |
| ----------------------- | ---------------------------------------------------------------- | ------------------------------------- |
| `events.v1`             | The whole feature, and the low-risk categories (chai, sports, …) | `EVENTS_ENABLED=false`                |
| `events.private_venues` | House and farmhouse parties (private venue, sealed address)      | `EVENTS_PRIVATE_VENUES_ENABLED=false` |
| `events.trips`          | Day and weekend trips (the only events that may charge upfront)  | `EVENTS_TRIPS_ENABLED=false`          |

With a flag stored in the admin console (Flags) the stored value decides and the env default is ignored; changes take
effect within 30 s. While `events.v1` is off every Events route except `GET /v1/me/host` answers `FEATURE_DISABLED`
and the apps hide the tab and the settings row. A high-risk category is `NOT_FOUND` for applicants and hosts while its
flag is off, and high-risk events cannot be created, listed or opened.

## Tunable limits (env, defaults)

`EVENTS_ADDRESS_REVEAL_HOURS` 3 (address opens this long before the start), `EVENTS_ADDRESS_AFTER_HOURS` 6 (and stays
open this long after the end), `EVENTS_ADDRESS_PURGE_HOURS` 48 (sealed address erased this long after the end),
`EVENTS_PROBATION_EVENTS` 3, `EVENTS_MIN_ACCOUNT_AGE_DAYS` 30, `EVENTS_GOOD_STANDING_DAYS` 90,
`EVENTS_CREATE_PER_DAY` 3, `EVENTS_JOIN_PER_DAY` 20, `EVENTS_REPORTS_PER_DAY` 10, `EVENTS_FEED_PER_PAGE` 2,
`EVENTS_ARCHIVE_DAYS` 30, `EVENTS_RATING_DAYS` 7, `EVENTS_REMINDER_HOURS` 2, `EVENTS_PAUSE_UPHELD_REPORTS` 2 (in
`EVENTS_PAUSE_WINDOW_DAYS` 60), `EVENTS_PAUSE_MIN_RATING` 2.5 over at least `EVENTS_PAUSE_MIN_RATINGS` 5,
`EVENTS_EMERGENCY_NUMBERS` (`label:number,label:number`, **must be set to real numbers**, e.g.
`Police:112,Women helpline:1091`).

## Before turning anything on (owner checklist)

1. **Lawyer review** of `docs/legal/events-legal-drafts.md` (Host Agreement, Code of Conduct, privacy notice section,
   terms additions, in-app tips). Everything there is marked "DRAFT — pending lawyer review".
   `PRIVACY_NOTICE_VERSION` is **not** changed by Phase 23; bump it only if the lawyer says a global re-acceptance is
   needed. Update the agreement version stored with applications (`agreementVersion` in the host status) when the text
   changes.
2. Set `EVENTS_EMERGENCY_NUMBERS` and `SUPPORT_EMAIL` to real, monitored values.
3. Staff: decide who reviews **host applications**, the **approval queue** (all high-risk events and every event of a
   host on probation) and **felt-unsafe rating flags**. Admin console → Events panels: Host applications, Event
   approvals, Rating flags, Categories, Localities. The two overdue alerts below assume a person answers within hours.
4. Add the **localities** (city + area names) for the cities you launch in (Events → Localities). Only the area and
   city are ever shown publicly. Categories are seeded and editable (Events → Categories); a category's `enabled`
   switch hides it without a deploy.
5. Turn on in this order, one step at a time, with the allowlist rule
   `{ "type": "users", "publicIds": ["<id1>", "<id2>"] }` (up to 500):
   1. `events.v1` for the beta group. Only low-risk, public-venue events exist.
   2. After a week without unsafe flags overdue: `events.private_venues` for the same group.
   3. `events.trips` last, and only once the owner has decided the trip rules (upfront payment is between guest and
      host; Vouch never processes or refunds money).
6. Watch **Grafana → Vouch — Events** and the alerts below. Widen the rule only after the owner approves.

## Kill switches

- Whole feature: Flags → `events.v1` off. Lists, details and join routes answer `FEATURE_DISABLED` at once; nothing
  needs cleaning up. Upcoming events stay in the database and come back when the flag does.
- One tier: Flags → `events.private_venues` or `events.trips` off. Events of that tier disappear from lists and details
  (`NOT_FOUND`); hosts of that tier cannot create new ones. Existing joins are untouched.
- One host: Admin → user → **Restrict** feature `events_host`. Their upcoming events are cancelled and approved guests
  are told (a generic "this event was cancelled", never why). Lifting the restriction does not revive the events.
- One event: Events → Event approvals → the event → **Cancel** (audited; guests are told).

## Review queues (staff)

- **Host applications:** approve (STUDENT_HOST or VERIFIED_ORGANISER), decline (reason shown to the applicant) or ask
  for more information. Eligibility is checked by the server (verified student, face check passed, phone verified,
  account age, good standing); staff see the application, never the organiser's sealed contact or registration unless
  they open it (audited, purpose `event_host_review` in the PII access log).
- **Event approvals:** all high-risk events and the first `EVENTS_PROBATION_EVENTS` events of every host wait here
  after text moderation passes. Approve, reject (a reason is required, shown to the host) or request changes. Low-risk
  events of a host who is off probation go live after moderation without review.
- **Rating flags:** a `felt_unsafe` tag opens a flag **at once**. Read the rating context and the event, talk to the
  host if needed, then resolve. The host is automatically paused when `EVENTS_PAUSE_UPHELD_REPORTS` reports are upheld
  within `EVENTS_PAUSE_WINDOW_DAYS`, or the average falls below `EVENTS_PAUSE_MIN_RATING` over at least
  `EVENTS_PAUSE_MIN_RATINGS` ratings; the pause appears in the same panel for a person to confirm or lift.
- **Address access log** (staff, audited): who opened a private address, when and in which role. It never contains the
  address. Use it for safety investigations only.

## A safety report about an event

1. Take it as any safety report (`docs/runbooks/incident.md` for anything urgent). Reports against an event use
   context `event`; reports against the host or an attendee are user reports with the event as context.
2. For a danger in progress, **cancel the event** first (Events → Event approvals → Cancel) and restrict the host, then
   investigate. Guests see only that the event was cancelled.
3. For lawful requests (`docs/runbooks/lawful-requests.md`): the address of a private venue is sealed with the PII key
   and exists only until `EVENTS_ADDRESS_PURGE_HOURS` after the event ends. Within that period it can be opened through
   the audited PII path (`event_address_access`). After the purge only ratings, reports and the access log remain.

## Alerts and what to do

| Alert                              | Meaning                                                  | Action                                                   |
| ---------------------------------- | -------------------------------------------------------- | -------------------------------------------------------- |
| `vouch-events-unsafe-flag-overdue` | A `felt_unsafe` flag is unreviewed for more than 2 hours | Work the Rating flags panel now                          |
| `vouch-events-high-risk-overdue`   | A high-risk event has waited for approval over 24 hours  | Approve, reject or request changes; or turn the tier off |
| `vouch-events-list-p95`            | `GET /v1/events` p95 above target                        | Check the DB (`events.events_upcoming` index), Redis     |

## Retention (jobs: `events.tick`, every 10 minutes)

- Ended events are archived after `EVENTS_ARCHIVE_DAYS`; the sealed private address is purged `EVENTS_ADDRESS_PURGE_HOURS`
  after the end (the sealed value is set to null; nothing recoverable remains).
- Ratings, reports, host decisions and the address access log are kept (safety). The access log holds no address.
- Reminders go out `EVENTS_REMINDER_HOURS` before the start to approved guests and the host. Push text never contains
  the address; it only asks the guest to open the app.
- Organiser documents (sealed, private `verification/event-organiser/`) are deleted `EVENTS_DOCUMENT_RETENTION_DAYS` (30)
  after the application is approved or declined, and at once on account deletion. Each staff view is in
  `platform.pii_access_log` (purpose `event_host_review`) and the audit log.
- Event covers live under the public `events/` prefix (EXIF-free WebP) only after the photo check passes. A cover
  stuck in review keeps its event in `pending_moderation`: work the photo review queue. A replaced cover is deleted.
- Account deletion cancels the person's upcoming hosted events (guests are told) and erases their personal event data
  (joins, settings, applications). Ratings stay without the rater's name.

## Where things are

Module `apps/api/src/modules/events/` (README there), contracts `packages/contracts/src/http/events*.js`, tests
`apps/api/test/modules/events/` and `apps/web/e2e/events.spec.js`, dashboard `infra/grafana/dashboards/events.json`,
ADRs 0103 to 0112.
