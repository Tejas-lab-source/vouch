# ADR 0064: Radar grid, distance bands and the crowd rule (Phase 18)

Status: accepted (owner, 2026-12-06, "Approved: start Phase 18" with the changes listed under "Owner changes").

## Context

Radar shows people near you as three distance bands, never as numbers or places. A phone reports a precise position (a few metres). The server must keep only what is needed to compute a band, and the answer must not let a client work out where someone is.

## Decision

- **Grid: geohash precision 7, implemented in our own pure code** (`radar/domain/cell.js`, about 60 lines: encode, decode to the cell centre, the 8 neighbours). A cell is about 153 m by 153 m at the equator and about 135 to 145 m wide across India (20°N to 28°N). No new dependency. Alternatives considered:
  - **H3 resolution 9** (hexagons, edge about 174 m): a better shape, but a new native-ish dependency for no gain at this size.
  - **Own square grid in metres**: equivalent, but geohash is a known, testable format with published test vectors.
  - **Geohash 6** (about 1.2 km): too coarse for a 250 m band. **Geohash 8** (about 38 m): finer than the stated goal, so it keeps more precision than needed.
- **Snapping is the first thing the server does.** `lat`, `lng` and `accuracy` are read from the request body, turned into a cell id, and dropped. They are never assigned to a variable that outlives the request handler's first function, never passed to a logger, a metric, an error or an event (ADR 0070).
- **Distance = between cell centres** (haversine), then a band: `very_close` < 250 m, `nearby` < 500 m, `around` < 1,000 m. Beyond 1,000 m the person is not returned. Two people in the same cell are `very_close` (centre distance 0). Because each position is moved by up to about 75 m per axis, a band edge is only accurate to about ±150 m. That fuzziness is intended.
- **Crowd rule (very_close).** For each viewer, a target is shown as `very_close` only if at least `RADAR_CROWD_MIN` (3) eligible people are `very_close` to that viewer at the same moment. Otherwise those people are shown as `nearby`. A lone person is therefore never labelled "very close", which would otherwise let someone confirm that one particular person is within 250 m.
- **Same idea for nearby, widening only.** After the very_close step, if exactly one person is left in `nearby` (counting those moved there), that person is shown as `around`. A single person in `around` is left as `around` (the widest band, nothing beyond it to widen into). Bands only ever widen, never narrow, so the rule can only hide information. Why `nearby` and not a count of 3: with a count of 3 at every level, Radar would show nobody in a quiet hostel, which is its main use; a count of 2 or more already stops "just that one person" from being isolated at 250 to 500 m, and the very_close step is where the real risk is.
- **Eligible** means: the person has an active session, is not in a private zone (ADR 0068), both visibility settings allow each other (ADR 0067), they are not restricted (ADR 0069), and either (a) they pass the discovery read check and the mutual preferences, or (b) they are an active match of the viewer and pass the read check **without** its "already swiped" rule (ADR 0067, matched pairs). Matched people count towards the crowd rule like anyone else.
- **Angle.** The server returns `angle` (0 to 359 whole degrees) per card: the first 2 bytes of `HMAC-SHA256(RADAR_ANGLE_SECRET, viewerId | targetId | sessionId)`, modulo 360. It is stable for a (viewer, target, session) so refreshing does not move the dot, and unrelated to the true bearing, so it carries no information. A new session gives a new angle. The ring radius within a band is chosen by the client from the band only.
- **No finer data in any response.** A card has: public id, name, age, photos, intent, verification badge, `band`, `angle`, `activity` (`now` if the person's last accepted ping was within 10 minutes, else `recently`). Never metres, cells, coordinates, bearings or timestamps.

## Consequences

- Band accuracy is deliberately about ±150 m; a test checks that a person 200 m away may be either `nearby` or `very_close` and never anything finer.
- The crowd rule means very_close appears only on busy places (a canteen, a library). That is the intended privacy behaviour.
- Tests (`apps/api/test/invariants`): lone person never `very_close`; three people produce `very_close`; bands only widen; no response key outside the allowed list.

## As built (Stage 6)

Status: accepted; this section records where the built code differs from the text above.

- **Grid:** geohash precision 7 in plain code (`radar/domain/cell.js`), as decided. A cell is about 137 to 153 m.
- **Keyed offset (ADR 0071, added in Stage 3b).** Bands are computed from the cell centre **after** a keyed shift of up to `RADAR_OFFSET_M` (150 m) per person: `HMAC-SHA256(RADAR_ANGLE_SECRET, "offset" | target | true cell | ISO week)`. The same for every viewer and every session, so repeated polling averages nothing. Because of it, the true band edge is only accurate to roughly ±150 m on top of the cell (this is the fuzziness this ADR already allowed, made larger and keyed).
- **Crowd rule:** exactly as written (`very_close` needs at least `RADAR_CROWD_MIN` = 3; a single person left in `nearby` is shown as `around`; bands only widen). Tests: `crowd.test.js`, `nearby.integration.test.js`, `invariants.integration.test.js`.
- **Angle and order:** one HMAC (`cardKey`, viewer | target | session) gives both the angle and the card order, which never follows distance.
- **Card as built:** `{ card, band, angle, activity, relation, matchId }`. `relation` is `none` or `matched`; `matchId` is the conversation id for a matched person and `null` otherwise. No distance, cell, coordinate, count or timestamp is returned (a key scan in the tests).
- **Hidden state is generic.** A person who is not shown (private place, shadow freeze, restriction handled separately) gets `state: "hidden"` and nothing else. See ADR 0065 and 0068.
