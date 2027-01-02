# Feature 40 · Free now and Meet here (meet on campus without location)

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

**Free now** is a tab inside Discover. You say "I'm free for 1 hour" for chai, food, a walk or
study, and choose who can see you (everyone, women only, or matches). You then see other students
on **your campus** who are also free and can **wave** at them. If they wave back, a normal match
is made and the chat opens with "You both waved" and three ready lines.

**Meet here** is in a matched chat. Either person picks a busy, public place on their campus and
a time (now, in 10 min, in 20 min). The other answers "OK, see you there", "Other place" or "Not
today". After OK each person shows their own status (Not left yet, On the way, Here).

Neither feature uses GPS, location or distance, and neither ever says someone is on campus. It
is a much simpler replacement for [Radar](23-radar.md), which stays as it is.

## 2. Status and flag

**Status: Built but switched off.** Two flags, both off by default, with no env var:
`free_now.v1` and `meet_here.v1` (Admin → Feature flags). Constants in code:

| Constant                | Value | Where                                      |
| ----------------------- | ----- | ------------------------------------------ |
| `FREE_NOW.crowdMin`     | 3     | fewer eligible people → nobody is shown    |
| Hour length             | 60 m  | always one hour                            |
| `FREE_NOW.wavesPerHour` | 20    | waves a person can send an hour            |
| `MEET.closeAfterMs`     | 2 h   | a plan closes 2 hours after its time       |
| `MEET.minPlaces`        | 2     | Meet here shows only with 2+ active places |

Constants live in `apps/api/src/modules/matching/application/free-now.js` and
`apps/api/src/modules/chat/application/meet.js`.

## 3. What the user sees

1. **Discover → Free now.** No campus yet → the existing campus picker. Otherwise "Free right
   now?": activity, "Who can see you", the button "I'm free for 1 hour" and "We never ask for
   your location. It turns off by itself."
2. **Also free now.** A top bar with the activity, minutes left and "I'm done". A list: photo,
   first name, age, "Chai until 5:30", one thing in common, and "Wave" (becomes "Waved").
3. **Quiet.** With fewer than 3 people: "Only a few people are free, so we keep everyone hidden.
   Check again in a bit." and "Invite a friend". No names and no number.
4. **"Riya waved at you".** A large photo, activity and time, the verified badge only if true,
   things in common, "Wave back" / "Not now", and "Riya won't be told if you choose not now."
5. **Chat.** "You both waved" and three ready lines for the activity.
6. **Meet here.** In a matched chat on a campus with places: "Pick a place to meet" opens a
   picker (map with pins if the campus has a map image, and a list), the time, and "Ask Riya".
   The other person sees "Meet at the canteen?" with the three answers and "Aman sees your
   answer, not your location." After OK: the place, time, spot, both statuses, "Message" and
   "Can't make it". When both are there: "You're both here".

Screens: `docs/phases/assets/phase34/` (light and dark).

## 4. Sequence diagram

```mermaid
sequenceDiagram
  participant A as Asha (web)
  participant API
  participant B as Arjun (web)
  A->>API: PUT /v1/free-now/session {chai, everyone}
  B->>API: PUT /v1/free-now/session {walk, everyone}
  A->>API: GET /v1/free-now
  API-->>A: state list (Discover check both ways, audience, 3+ rule)
  A->>API: POST /v1/free-now/waves {targetId}
  API-->>A: {ok:true} (always)
  API-->>B: socket free_now.changed + push "Someone waved at you on Vouch"
  B->>API: POST /v1/free-now/waves/{id}/back
  API-->>B: {matchId} (pair lock: one match)
  B->>API: POST /v1/conversations/{id}/meet {placeId, inMinutes}
  API-->>A: meet card (chat message) + meet.update
  A->>API: POST .../meet/{planId}/answer {ok}
  A->>API: PUT .../meet/{planId}/status {on_the_way}
```

## 5. Full code flow

1. **Client:** `packages/features-core/src/free-now/index.js` (`useFreeNow`,
   `useFreeNowActions`, `useFreeNowIntro`, `useFreeNowCampus`, `useMeet`, `useMeetActions`,
   `freeNowScreen`, `meetStage`). Web: `apps/web/src/features/free-now/` and
   `apps/web/src/features/meet-here/`, registered in `apps/web/src/app/features.js` (slots
   `discover.tabs`, `chat.starters`, `chat.gameBar`, `chat.messageRenderers`). Mobile: the same
   folders under `apps/mobile/src/features/`. No polling: read on open, Refresh, pull-to-refresh,
   focus and realtime (`free_now.changed`, `meet.update`).
2. **Gate:** `gate(ctx)` in `matching/application/free-now.js`: active user (`FORBIDDEN`),
   `free_now.v1` on (`FEATURE_DISABLED`), no open Radar restriction (`FEATURE_RESTRICTED`; "I'm
   done" still works). No campus → `CAMPUS_REQUIRED`.
3. **Start / end:** `PUT` / `DELETE /v1/free-now/session`. One row per person; a new start
   replaces it; `ends_at` is one hour later.
4. **List:** `GET /v1/free-now`: not free → `not_free`. Otherwise people free on the campus
   (`ends_at > now`), then `eligibleFor`: `discovery.eligibleAmong` (blocks both ways, bans,
   account and profile state, privacy, preferences both ways), Radar restriction, then each
   side's audience. Under 3 → `quiet` with nothing else. Who was shown is saved in Redis for the
   hour (`adapters/redis/free-shown.js`).
5. **Wave:** `POST /v1/free-now/waves` always answers `{ ok: true }`. It counts only for someone
   in your latest list, once per person per hour, 20 an hour. Emits `freenow.wave_received.v1`
   → push template `freenow.wave` (matches preference, quiet hours).
6. **Wave back:** `POST /v1/free-now/waves/{id}/back` makes the match under the pair lock (two
   waves at once → one match; an existing match → that chat). **Not now:** `.../dismiss` stores
   the receiver's hour on the wave; never in any answer to the sender.
7. **Meet here:** `chat/application/meet.js`: `GET/POST /v1/conversations/{id}/meet`,
   `POST .../meet/{planId}/answer`, `PUT .../status` (own only; the body has no user id),
   `POST .../cancel`. Members only (`NOT_A_MEMBER`; a foreign plan → `NOT_FOUND`). Each step
   posts a `meet` card message. The plan expires when read, 2 hours after its time.
8. **Events:** block (waves between them gone, plan closed with the chat), ban and deletion
   (hour and waves gone) in `matching/application/consumers.js`; unmatch/block closes the chat
   and its plan.
9. **Staff:** `/v1/admin/meet-places` (admin role), audited `meet.place_created` /
   `meet.place_updated`. Admin panel "Meet places" (`apps/admin/src/features/meet-places/`).
10. **Jobs:** no new job. The nightly `matching.retentionTick` deletes ended hours and expired
    waves; the nightly `chat.retentionTick` deletes statuses of plans that are over.

## 6. Data flow with fake examples

- Asha starts: `free_sessions {user_id: A, activity: chai, audience: everyone, ends_at: 17:30}`.
- She waves at Arjun: `free_waves {sender A, target R, sender_session_id S1, expires_at 17:30}`.
- Arjun waves back: a `matching.matches` row and `free_waves.match_id` set, so the chat can say
  "You both waved".
- Arjun asks to meet at "Demo Canteen" in 10 min: `chat.meet_plans {state: asked, meet_at:
17:10}` and a message `kind: meet, body {pid, c: 'ask', p: 'Demo Canteen', at}`.
- Asha: OK → `state: accepted`; "On the way" → `meet_statuses {plan, A, on_the_way}`.

## 7. Tables and Redis keys

`matching.free_sessions`, `matching.free_waves`, `chat.meet_places`, `chat.meet_plans`,
`chat.meet_statuses` (see `docs/data-model.md`). Redis: the shown set per person and hour, and
rate-limit keys `matching:free:list:{uid}` and `matching:free:wave:{uid}`. No location column
or key anywhere.

## 8. External services

None new. Push goes through the existing notifications module. The campus map is an optional SVG
in the repo (`apps/web/public/campus-maps/{campusId}.svg`, listed in
`chat/domain/meet-maps.js`). Only a made-up demo map exists.

## 9. Security checks and limits

The server enforces everything. You must be free to see anyone. The crowd rule runs in the API.
Waves give one answer whatever happens. "Not now" is never sent to the sender. Plans are for
members only, and each person changes only their own status. Rate limits apply to lists and waves.

## 10. What can go wrong

- No campus set → the campus picker shows first.
- Campus with fewer than 2 active places → no Meet here button.
- Both flags on with Phase 33 starters → two sets of ready lines in the same chat.
- Mobile shows the Meet here list without the map image.

## 11. Tests that cover it

`apps/api/test/modules/phase34/free-now.integration.test.js` (16) and
`meet-here.integration.test.js` (8); `packages/features-core/test/free-now.test.js`;
`apps/web/e2e/free-now.spec.js` (whole flow with screenshots, and the admin panel).

## 12. Summary

An hour of "I'm free" and a wave, then a normal match; and a simple "meet here?" card in the
chat. No location, no polling, no new job. It is off until the owner turns on the two flags.
