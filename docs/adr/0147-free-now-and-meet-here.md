# ADR 0147: Free now and Meet here (no location, a simple Radar replacement)

Status: accepted (owner, 2027-01-02: "Approved: start Phase 34 "Free now + Meet here". The plan
below is approved"). Both features are behind flags that are off by default: `free_now.v1` and
`meet_here.v1`. Radar is not changed.

## Context

Radar (Phase 18/29) needs GPS, background location, distance bands, trilateration guards and a
sweeper job. It is costly to run and hard to explain, and it needs a lawyer-reviewed location
notice. The owner asked for a much simpler way to meet on campus that works with **no location
of any kind**, costs almost nothing and fits on a free server plan.

## Decision

### Free now (tab inside Discover, matching module)

1. A person says "I'm free for 1 hour" with an activity (chai, food, walk, study) and an
   audience (everyone, women only, matches). One row per person in `matching.free_sessions`.
   Starting again replaces it, and it always ends 1 hour after it starts.
2. **You must be free to see others.** `GET /v1/free-now` answers `not_free` with no people if
   you are not.
3. The list is people on **your campus** (`identity.users.campus_id`) who are free now. It uses
   the **Discover read check unchanged** (`discovery.eligibleAmong`: blocks both ways, bans,
   restrictions, account and profile state, privacy, gender/interest preferences both ways), then
   the audience rules **both ways**: "women only" means that person sees only women and only a
   woman can see or wave at them; "matches" means active matches only.
4. **Crowd rule.** Fewer than 3 eligible people → `state: "quiet"`. The answer has no people, no
   names and no number, from the API too.
5. **Waves are not likes.** They live in `matching.free_waves`, never count as likes or use the
   like limit, and end with the sender's hour. You can wave only at someone from your latest list
   (a Redis set for your hour), once per person per hour, 20 an hour. The answer is always
   `{ ok: true }` with the same work done, so waving at someone you were not shown tells you
   nothing.
6. **Wave back** makes a normal match under the same pair lock and unique pair as every match, so
   two waves at once make one match, and an existing match opens the existing chat. The chat opens
   with "You both waved" and three ready lines for the activity.
7. **Not now** hides the wave for the receiver's current hour only. It is not a pass and is never
   in any answer to the sender.
8. Push "Someone waved at you on Vouch" through the existing notifications module (its settings
   and quiet hours; template `freenow.wave`, under the matches preference).
9. **Restrictions.** There is no separate Free now restriction: an open **Radar** restriction
   (`safety.feature_restrictions`, feature `radar`) also keeps a person off Free now, because Free
   now replaces Radar for meeting on campus. It is checked on every read: they get
   `FEATURE_RESTRICTED` (except "I'm done") and are never listed or shown as a wave. No migration
   and no new admin screen.
10. Block, ban, restriction, account deletion or "I'm done" removes the person at once (existing
    events, consumed by matching).

### Meet here (matched chat, chat module)

1. Shown only in a matched chat when both people are on the same campus and that campus has at
   least 2 active places. Places are `chat.meet_places`: name, note, exact spot, icon, and a pin as
   **x/y percent of a map image**, not coordinates. Staff add, edit, reorder and turn off places
   in the admin console (admin role, audited `meet.place_created` / `meet.place_updated`).
2. One optional map image per campus, in the repo (`apps/web/public/campus-maps/{campusId}.svg`,
   listed in `chat/domain/meet-maps.js`). No image → list only. No map service. The repo holds
   only a **made-up** demo map and made-up demo places (local seed and tests). No real JIIT
   places or map are invented.
3. A plan is a chat message of kind `meet` (server-posted only) plus `chat.meet_plans`: ask (place
   and Now / In 10 min / In 20 min), "OK, see you there", "Other place" (replaces the plan), "Not
   today", "Can't make it". One open plan per chat. It closes on cancel, 2 hours after the time
   (checked when read) or at once on block or unmatch (the existing chat close hook).
4. After OK each person sets **only their own** status (Not left yet → On the way → Here) in
   `chat.meet_statuses`. The body carries no user id, so nobody can change the other's status.
   "You're both here" shows when both are there. Members only. A foreign plan id gives
   `NOT_FOUND`.
5. Realtime `meet.update`. Offline push uses the existing chat rule (generic text, **no place on
   the lock screen**).

### Cheap by design

No every-minute job and no polling. Expiry is checked on every read. Clients read on open,
Refresh, pull-to-refresh, focus and realtime events. Ended hours and expired waves are deleted by
the existing nightly `matching.retentionTick`, and statuses of plans that are over by the
existing nightly `chat.retentionTick`, so nothing lasts longer than about a day.

## Consequences

- No location, distance or "is on campus now" claim exists anywhere: no such column, field or
  string (tested in the API, contracts and i18n).
- Plans and their cards follow chat retention and report evidence with no new code path.
- The web initial bundle is 199.1 KB of the 200 KB budget. Everything new is lazy, but headroom
  is small.
- Mobile shows the Meet here list without the map image (the image path is web-relative).
- The privacy notice section is a draft for lawyer review
  (`docs/legal/privacy-notice-free-now-draft.md`). The flags stay off in production until the
  owner turns them on.
