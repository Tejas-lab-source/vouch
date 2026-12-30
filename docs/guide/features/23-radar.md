# Feature 23 · Radar (who is nearby on campus)

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Radar shows students who are near you on campus right now, without ever showing exactly where
they are. It only says rough distance **bands**: "very close" (under 250 m), "nearby" (under
500 m) or "around" (under 1 km). There is also a campus map that shows how busy named areas are.
From a Radar card you can like, pass or **wave**. A wave is a light "hi" that counts as a like.

## 2. Status and flag

**Status: Built but switched off.** `radar.v1` (`RADAR_ENABLED`, default false). Other code
defaults (`packages/contracts/src/env.js`):

| Setting                                 | Default | Meaning                                           |
| --------------------------------------- | ------- | ------------------------------------------------- |
| `RADAR_MAX_ACCURACY_M`                  | 200     | GPS readings worse than this are refused          |
| `RADAR_PING_MIN_SECONDS`                | 45      | positions sent faster are ignored                 |
| `RADAR_PRESENCE_TTL_SECONDS`            | 900     | a silent phone disappears after 15 minutes        |
| `RADAR_ACTIVE_NOW_SECONDS`              | 180     | "active now" label                                |
| `RADAR_ON_MAX_HOURS`                    | 12      | Radar switches itself off after this              |
| `RADAR_CROWD_MIN`                       | 3       | fewer people than this → nobody is shown          |
| `RADAR_OFFSET_M`                        | 150     | each person's shown spot is moved by up to this   |
| `RADAR_MAX_CELLS_PER_HOUR` / `_PER_DAY` | 4 / 12  | distinct places you may **search from**           |
| `RADAR_MAX_SPEED_MPS`                   | 30      | faster "movement" is ignored as fake              |
| `RADAR_ZONES_MAX`                       | 5       | private places per person                         |
| `RADAR_MAP_MIN_PEOPLE`                  | 5       | an area shows "busy" only with at least this many |

I cannot see the production Admin flags; these are the code defaults only. Note that the mobile
"Radar 2.0" screens (Phase 29F) are still marked pending in `docs/PROGRESS.md`, so parts of the
client may be **Not confirmed**.

## 3. What the user sees

1. On the Radar page (`RadarPage`) they first accept the Radar consent
   ([feature 06](06-consents-and-privacy-notice.md)) and must choose who can see them:
   "matches only" or "all students". There is no default.
2. They turn Radar on. The phone sends its position now and then. The screen says "waiting",
   "visible" or "hidden".
3. They can mark up to 5 **private places**, such as their hostel. In a private place they are
   hidden and see nobody.
4. They tap "Search". They see cards with a distance band and maybe "active now", in a random
   order (never sorted by distance).
5. They like, pass or wave. A like that is returned is a match.
6. "Radar likes" lists people who liked them from Radar. The campus map shows "busy" or
   "very busy" areas.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant U as Phone app
  participant A as API radar
  participant R as Redis (live state)
  participant P as Postgres
  participant M as matching
  U->>A: PUT /v1/radar/presence (turn on)
  A->>P: check consent and visibility choice
  U->>A: PUT /v1/radar/position {lat, lng, accuracyM}
  A->>A: snap to a grid cell, drop raw numbers
  A->>R: private zone? speed? store cell in GEO index
  U->>A: POST /v1/radar/search
  A->>R: people around the search cell
  A->>A: offset, band, eligibility, crowd rule
  A-->>U: cards with bands only
  U->>A: POST /v1/radar/swipes {like}
  A->>M: radarSwipe (like or pass)
```

## 5. Full code flow

1. **Client:** `apps/web/src/pages/radar/RadarPage.jsx` uses `packages/features-core/src/radar/index.js`:
   `useRadarEnabled`, `useRadarConsent`, `useRadarSettings`, `useRadarPresenceActions`,
   `useRadarPing`, `useRadarSearch`, `useRadarSwipe`, `useWave`, `useRadarMap`, `useRadarLikes`
   and `usePrivateZones`. On a phone, `useRadarPing` sends positions in the background.
2. **The gate:** `gate(ctx)` in `apps/api/src/modules/radar/application/radar.js`: active user
   (`FORBIDDEN`), `radar.v1` on (`FEATURE_DISABLED`). It also needs the two server secrets
   `RADAR_ZONE_SECRET` and `RADAR_ANGLE_SECRET` (`ready()`). Without them Radar stays off even if
   the flag is on. `refuseIfRestricted` turns Radar off and
   returns `FEATURE_RESTRICTED` with no reason for people with a radar restriction.
3. **Settings:** `PUT /v1/me/radar-settings` → `radar.putSettings` saves the visibility
   (`nobody`, `matches_only` or `all_students`, from `packages/contracts/src/common/radar.js`).
4. **Turn on:** `PUT /v1/radar/presence` → `radar.enablePresence` → `turnOn`: needs the consent
   (`CONSENT_REQUIRED`) and a chosen visibility. It stores the "on until" time (12 hours max).
5. **Send a position:** `PUT /v1/radar/position` → `radar.sendPosition`:
   - `snap` turns the raw latitude and longitude into a **grid cell** (`encodeCell` in
     `apps/api/src/modules/radar/domain/cell.js`, precision 7, a square of about 150 m). After this
     line the raw numbers are never read again or stored. Bad accuracy →
     `RADAR_ACCURACY_TOO_LOW`.
   - Radar off or visibility "nobody" → `RADAR_NOT_ACTIVE` (this also stops the phone's background
     task).
   - `live.gate` ignores positions sent faster than every 45 seconds. A running freeze also
     ignores them, without telling the person why.
   - Private place check: `crypto.inZone` compares the cell with the zone's hashed cells
     (`apps/api/src/modules/radar/adapters/crypto.js`). Inside → `live.hide`: out of the map, and
     no cell is kept.
   - Speed check: `speedMps` (`apps/api/src/modules/radar/domain/crowd.js`). Above 30 m/s the ping
     is dropped. Repeated odd movement can freeze or restrict the person.
   - `live.place` stores the cell in a Redis GEO index for the campus cluster.
6. **Search:** `POST /v1/radar/search` → `radar.search` → `computeNearby`:
   - Rate limit `radar:nearby:{uid}` (12 a minute).
   - The search spot is limited to 4 new places an hour and 12 a day (`live.noteSearchCell`). Past
     that, the last allowed spot is used. This stops someone from walking around to work out where
     a person is (**trilateration**: finding a point from distances measured from several places).
   - `live.around` finds people near the cell. Each person's shown spot is moved by a fixed
     secret **offset** (`crypto.offset`, the same for every viewer that week), then `bandOf` gives
     the band.
   - Eligibility is checked at read time for both people: blocks, visibility, profile privacy and
     discovery rules.
   - `applyCrowdRule` (`crowd.js`): with fewer than 3 eligible people, nobody is shown.
   - The order is a stable pseudo-random one, never by distance. `live.saveShown` remembers who was
     shown, because only they may be liked or passed next.
7. **Like, pass or wave:** `POST /v1/radar/swipes` → `radar.swipe` → `matching.radarSwipe`
   (`apps/api/src/modules/matching/application/swipe.js`), the same matching as
   [feature 14](14-swipes-and-likes.md) with `source: 'radar'`. A like emits `radar.like_received.v1` → push
   template `radar.like`. A match uses template `match.radar`. Radar passes are kept 180 days
   (`RADAR_PASS_RETENTION_MS`). `POST /v1/radar/waves` → `radar.wave` → `matching.waveLike`,
   limited to 20 an hour and 30 a day.
8. **Likes list:** `GET /v1/me/radar/likes` → `radar.listLikes` → `matching.radarLikesIn`.
9. **Map:** `GET /v1/radar/map` → `radar.getMap`: counts people per staff-drawn area
   (`radar.campus_areas`). Under 5 people → no label. 15 or more → "very busy". Everyone on the
   campus gets the same cached answer.
10. **Private places:** `PUT /v1/me/radar/private-zones/{zoneId}` → `radar.putZone` stores only
    keyed hashes of the cells (`cellHashes`) in `radar.private_zones`, never the position.
11. **Turn off:** `DELETE /v1/radar/presence` → `radar.disablePresence`.
12. **Events:** consent withdrawal (`user.radar_consent_withdrawn.v1`), restriction
    (`feature.restricted.v1`), ban and deletion end the person's live state at once.
13. **Job:** `radar.sweep` every minute removes expired people from the GEO index.
14. **Staff:** `/v1/admin/radar/areas` → `radar.area_created` / `area_updated` / `area_removed`
    in the audit log.

## 6. Data flow with fake examples

```json
{ "lat": 12.9716, "lng": 77.5946, "accuracyM": 35 }
```

The server keeps only the cell (for example `"tdr1v9q"`). Search answer (shape `RadarCard` in
`packages/contracts/src/http/radar.js`). The `angle` is only for drawing the dot on the radar
circle. It comes from a secret key per session, not from the real direction:

```json
{
  "state": "visible",
  "cards": [
    {
      "card": { "id": "u-7…", "firstName": "Diya", "…": "the normal profile card" },
      "band": "nearby",
      "angle": 212,
      "activity": "now",
      "relation": "none",
      "matchId": null
    }
  ]
}
```

## 7. Tables and Redis keys

Postgres: `radar.settings`, `radar.private_zones` and `radar.campus_areas`, plus
`matching.swipes` and `matching.matches` for likes. Redis (live state, nothing permanent):
`radar:geo:{cluster}` (the GEO index), `radar:exp:{cluster}`, `radar:ping:{uid}`,
`radar:freeze:{uid}`, `radar:anom:{uid}`, `radar:cells:{uid}`, `radar:cells24:{uid}`,
`radar:near:{uid}` (search cache), `radar:map:{cluster}` and `radar:clusters`.

## 8. External services

None. The phone's GPS is the only input. Push uses Expo
([feature 25](25-notifications.md)).

## 9. Security checks and limits

- Raw positions are never stored. Only a 150 m cell, kept in Redis for minutes.
- Only distance bands are shown, from a moved spot, in a random order.
- The crowd rule hides everyone when fewer than 3 people are around.
- Search spots are limited to stop trilateration. Fake speed is ignored.
- Private places hide you and are stored only as keyed hashes.
- Explicit consent and an explicit visibility choice, with no default.
- Restrictions answer only `FEATURE_RESTRICTED`, with no detail.

## 10. What can go wrong

| Problem             | Code                     | User sees                                                                                        |
| ------------------- | ------------------------ | ------------------------------------------------------------------------------------------------ |
| Weak GPS            | `RADAR_ACCURACY_TOO_LOW` | "Your phone could not find your location accurately enough. Move to an open area and try again." |
| Radar off           | `RADAR_NOT_ACTIVE`       | "Radar is off. Turn it on to continue."                                                          |
| No consent          | `CONSENT_REQUIRED`       | The consent screen                                                                               |
| Too many searches   | `RATE_LIMITED`           | "Try again in a moment"                                                                          |
| Fewer than 3 people | —                        | "Nobody around right now"                                                                        |
| Restricted          | `FEATURE_RESTRICTED`     | Radar is not available                                                                           |

## 11. Tests that cover it

- `apps/api/test/modules/radar/`: `cell.test.js`, `crowd.test.js`, `offset.test.js`,
  `trilateration.test.js`, `nearby.integration.test.js`, `privacy.integration.test.js`,
  `presence.integration.test.js`, `search-map.integration.test.js`, `likes.integration.test.js`,
  `like-push.integration.test.js`, `wave.integration.test.js`, `abuse.integration.test.js`,
  `reports.integration.test.js`, `invariants.integration.test.js` and
  `scenario.integration.test.js`.
- `apps/web/e2e/radar.spec.js`.

## 12. Summary

1. Radar shows nearby students in rough bands. Off by default.
2. Positions become 150 m cells at once and live only in Redis.
3. Offsets, random order, the crowd rule and search limits protect locations.
4. Private places hide you completely.
5. Likes and waves go through the normal matching code.
