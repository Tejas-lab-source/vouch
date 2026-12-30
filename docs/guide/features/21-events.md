# Feature 21 · Events (student meet-ups)

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Verified students can **host** small events, such as a study group, a cricket match or a trip.
Other students ask to join, and the host approves them. Events have three risk **tiers**: `low`
(public places), `private_venue` (someone's home) and `trip`. Riskier events always need staff
approval, and a private address is shown only to approved guests, only around the event time,
and is deleted afterwards.

## 2. Status and flag

**Status: Built but switched off.** Code defaults (`apps/api/src/platform/flag-registry.js` and
`packages/contracts/src/env.js`):

| Flag / setting                                                                              | Default                                     |
| ------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `events.v1` (`EVENTS_ENABLED`)                                                              | off. Needed for everything                  |
| `events.private_venues` (`EVENTS_PRIVATE_VENUES_ENABLED`)                                   | off                                         |
| `events.trips` (`EVENTS_TRIPS_ENABLED`)                                                     | off                                         |
| `EVENTS_CREATE_PER_DAY` / `EVENTS_JOIN_PER_DAY`                                             | 3 / 20                                      |
| `EVENTS_PROBATION_EVENTS`                                                                   | 3 (a new host's first 3 events go to staff) |
| `EVENTS_MIN_ACCOUNT_AGE_DAYS` / `EVENTS_GOOD_STANDING_DAYS`                                 | 30 / 90                                     |
| `EVENTS_ADDRESS_REVEAL_HOURS` / `EVENTS_ADDRESS_AFTER_HOURS` / `EVENTS_ADDRESS_PURGE_HOURS` | 3 / 6 / 48                                  |
| `EVENTS_RATING_DAYS` / `EVENTS_REMINDER_HOURS`                                              | 7 / 2                                       |

`events.config` is on the student-lock exempt list, so anyone signed in can read the settings.
I cannot see the production Admin flags; these are the code defaults only.

## 3. What the user sees

1. The Events tab (`EventsPage`) lists events by "Today", "This week" and "Later"
   (`sectionOf`).
2. To host, they first apply (`HostApply`). They need a verified account, a face check, a verified
   phone, an account at least 30 days old and no bans, upheld reports or restrictions in the last
   90 days. The screen lists what is missing.
3. A host fills in the event form (`EventForm`): title, description, rules, time, area, venue type,
   capacity, cost, minimum age, women-only and a cover photo.
4. Low-risk events from experienced hosts go live at once. Others say "Waiting for approval".
5. Guests tap "Ask to join" (`EventDetail`). Riskier events first show safety tips to accept.
   The host approves or declines in `ManageEvent`. A full event puts people on a waitlist.
6. An approved guest of a private-venue event can open the address from 3 hours before the start
   until 6 hours after the end.
7. After the event, guests can rate the host within 7 days. Anyone can report an event
   (`ReportDialog`). A host can add a trusted contact (`TrustedContact`, saved with `PUT /v1/me/event-settings`,
   which encrypts it).

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant H as Host app
  participant A as API events
  participant G as gossip moderation
  participant P as Postgres
  participant S as Staff
  participant U as Guest app
  H->>A: POST /v1/events (eventId, event)
  A->>A: gate (events.v1), requireHost, rate limit
  A->>A: scan text for contact details
  A->>G: moderateText (pass, hold or block)
  A->>A: routeEvent (auto_live or admin)
  A->>P: insert event (address sealed if private)
  alt needs approval
    S->>A: POST /v1/admin/events/{id}/decision
  end
  U->>A: POST /v1/events/{id}/join
  A->>P: join row (approved, requested or waitlisted)
  A->>H: push join_request (batched)
  U->>A: GET /v1/events/{id}/address (in the time window)
  A->>P: log address access
```

## 5. Full code flow

1. **Web:** `apps/web/src/pages/events/EventsPage.jsx` and the components in
   `apps/web/src/features/events/` use the hooks in `packages/features-core/src/hosted-events/index.js` (for example `useEventList`).
   (The folder `packages/features-core/src/events/` is something else: the small event hub that
   passes socket events to screens.)
2. **The gate:** each use case starts with `gate(ctx)` (`apps/api/src/modules/events/application/common.js`):
   active user (`FORBIDDEN`) and `events.v1` on (`FEATURE_DISABLED`). It also reads the two tier
   flags. `tierAvailable` and `flagOfTier` (`apps/api/src/modules/events/domain/rules.js`) decide
   which tiers exist. The events routes are also student-only
   ([feature 05](05-student-status-and-graduation.md)).
3. **Become a host:** `GET /v1/me/host` (`events.getHost`) shows the status, and
   `POST /v1/me/host-application` → `events.applyAsHost`
   (`apps/api/src/modules/events/application/hosts.js`). `eligibilityOf` checks verified, face,
   phone, account age and good standing (no ban, no upheld report, no restriction on radar,
   gossip, search or events hosting in 90 days). Missing items → `EVENT_HOST_INELIGIBLE` with
   `details.missing`. A "Verified Organiser" can add a document: it is read from the private
   upload (`media.takeProof`), encrypted with `pii.seal` and stored at
   `verification/event-organiser/{id}.enc`. Staff decide with
   `POST /v1/admin/events/host-applications/{id}/decision` (`host.approved.v1`).
4. **Create:** `POST /v1/events` → `events.create` (`apps/api/src/modules/events/application/events.js`):
   - `requireHost`: no host → `EVENT_HOST_REQUIRED`. Paused or restricted → `FEATURE_RESTRICTED`.
   - The client sends its own `eventId`, so a retry finds the existing event.
   - Rate limit `events:create:{uid}` (3 a day).
   - `resolveInput` checks the category, locality and times. `hostMayHost` and `costAllowed` check
     the host type against the tier and cost.
   - `scanText` → `scanForContact` refuses phone numbers, links and payment details
     (`EVENT_TEXT_REJECTED`, "Remove contact details, links and payment details from the text.").
   - `moderate` → `gossip.moderateText` (the same text moderation as gossip,
     [feature 22](22-gossip.md)). `block` → `EVENT_TEXT_REJECTED`. `hold` → staff review.
   - `routeEvent`: a high-risk tier, or a host still in probation (fewer than 3 decided events)
     → `admin`. Otherwise `auto_live`. A tier that is off → `NOT_FOUND`.
   - `addressFields`: a public venue keeps the address in plain text. A private one is encrypted
     (`addressSealed`).
   - `coverState` waits for the cover photo check. A rejected cover → `VALIDATION_FAILED`.
   - Insert into `events.events` and emit **`event.created.v1`** (and **`event.approved.v1`** with
     `by: auto` when it goes live).
5. **List and read:** `GET /v1/events` → `events.list`, `GET /v1/events/{eventId}` → `events.get`
   and `GET /v1/events/mine` → `events.mine`. `canSee` / `eventVisible`
   (`packages/domain/src/visibility.js`) hide events by college, audience, women-only, age and
   blocks.
6. **Join:** `POST /v1/events/{eventId}/join` → `events.requestJoin`
   (`apps/api/src/modules/events/application/joins.js`):
   - An active profile is needed (`PROFILE_INCOMPLETE`). Hosts cannot join their own event.
     Declined or removed people cannot ask again (`FORBIDDEN`).
   - Non-low tiers need `acceptedSafetyTips` (`CONSENT_REQUIRED`).
   - Rate limit `events:join:{uid}` (20 a day).
   - Under a lock: full → `waitlisted`; `autoApprove` → `approved` (and `event.join_approved.v1`);
     otherwise `requested`. The host gets one batched push (`notify` → template `events.notice`).
   - The host decides with `POST /v1/events/{eventId}/requests/decision` (`events.decideRequests`).
7. **Address:** `GET /v1/events/{eventId}/address` → `events.address`: only for private venues,
   only for the host or an approved guest. Others who cannot see the event get `NOT_FOUND`, and
   others who can get `FORBIDDEN`. Outside `addressWindow` (3 hours before to 6 hours after) →
   `ADDRESS_NOT_AVAILABLE` with `availableAt`. Every opening is logged in
   `events.address_access_log`, and staff can see who opened it.
8. **Edit and cancel:** `events.update` (a significant change, `significantChange`, notifies the
   guests and may need approval again) and `events.cancel` (`event.cancelled.v1`, push
   `event_cancelled`).
9. **Ratings:** `POST /v1/events/{eventId}/ratings` → `events.rate`
   (`apps/api/src/modules/events/application/ratings.js`). Only approved guests who attended,
   within 7 days after the end. Low ratings with notes can create `events.rating_flags` for staff.
   `checkPause` → `shouldPauseHost` pauses a host with 2 upheld reports in 60 days or an average
   below 2.5 over at least 5 ratings.
10. **The job `events.tick`** (every 10 minutes, `apps/api/src/modules/events/application/lifecycle.js`
    → `tick`) does six small chores. It marks events `ended`. It sends reminders 2 hours before.
    It asks guests to rate. It archives old events after 30 days. It deletes private addresses
    48 hours after the end and organiser documents after 30 days. It also checks host pauses.
11. **Staff:** `apps/api/src/modules/events/application/staff.js` → approvals (`decide`,
    `cancel`), categories, localities and the address-access view, under `/v1/admin/events/...`.
12. **Feed:** `feedItems` / `feedPage` in `lifecycle.js` give up to `EVENTS_FEED_PER_PAGE` (2)
    events per club feed page ([feature 18](18-club-feed.md)).

## 6. Data flow with fake examples

`POST /v1/events` (shortened, fake data):

```json
{
  "eventId": "e-1…",
  "event": {
    "title": "Sunday cricket",
    "description": "Friendly match, all levels welcome.",
    "rules": "Be on time.",
    "category": "sports",
    "startsAt": "2027-01-03T04:30:00.000Z",
    "endsAt": "2027-01-03T07:30:00.000Z",
    "venueType": "public",
    "address": "FakeTech sports ground",
    "localityId": "loc-1…",
    "capacity": 12,
    "cost": { "kind": "free" },
    "audience": "college",
    "autoApprove": false
  }
}
```

The answer is the event detail with `status: "live"` or `"pending_approval"`.

## 7. Tables and Redis keys

`events.events` (`address_sealed`, `public_address`, `status`, `tier`), `events.joins`,
`events.hosts`, `events.host_applications`, `events.ratings`, `events.rating_flags`,
`events.address_access_log`, `events.categories`, `events.localities`, `events.cover_images` and
`events.settings` (encrypted trusted contact). Private storage:
`verification/event-organiser/{id}.enc`. Redis: `events:create:{uid}`, `events:join:{uid}` and the
push batching keys.

## 8. External services

The photo checker (cover), private file storage (organiser documents), Expo push and the text
moderation used by gossip.

## 9. Security checks and limits

- Strict host rules (verified, face, phone, 30-day account, good standing).
- Riskier tiers and new hosts always go to staff.
- No contact details, links or payment details in the text.
- Private addresses are encrypted, shown only to approved guests in a time window, logged, and
  deleted 48 hours after the end.
- Organiser documents and trusted contacts are encrypted.
- Hosts are paused automatically after upheld reports or bad ratings.

## 10. What can go wrong

| Problem                   | Code                    | User sees                                                          |
| ------------------------- | ----------------------- | ------------------------------------------------------------------ |
| Not a host                | `EVENT_HOST_REQUIRED`   | "Apply to host first"                                              |
| Not eligible to host      | `EVENT_HOST_INELIGIBLE` | The list of missing items                                          |
| Contact details in text   | `EVENT_TEXT_REJECTED`   | "Remove contact details, links and payment details from the text." |
| Too early for the address | `ADDRESS_NOT_AVAILABLE` | The time it opens                                                  |
| Safety tips not accepted  | `CONSENT_REQUIRED`      | "Read the safety tips first."                                      |
| Host paused               | `FEATURE_RESTRICTED`    | Hosting is blocked                                                 |

## 11. Tests that cover it

- `apps/api/test/modules/events/flow.integration.test.js`, `flags.integration.test.js`,
  `safety.integration.test.js`, `media.integration.test.js`, `feed.integration.test.js` and
  `perf.integration.test.js`.
- `packages/features-core/test/hosted-events.test.jsx` and `apps/web/e2e/events.spec.js`.

## 12. Summary

1. Verified students host events in three risk tiers. Off by default.
2. Text is scanned and moderated. Risky tiers and new hosts go to staff.
3. Guests ask to join, and the host approves. A full event has a waitlist.
4. Private addresses are encrypted, time-limited, logged and deleted later.
5. A 10-minute job ends, reminds, archives, purges and pauses hosts.
