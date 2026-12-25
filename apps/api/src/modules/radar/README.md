# radar

- **Purpose:** Vouch Radar (Phase 18, ADRs 0064 to 0071): opt-in, mutual, location-based discovery shown only as distance bands. Stages 2 and 3 (this): the session, the position, the person's settings and private zones, the events that end a session, and `GET /v1/radar/nearby` (bands, crowd rule, read-time eligibility, speed check, a keyed offset before banding, and hourly (4) and daily (16) distinct-cell limits with a shadow freeze). Stage 4 adds `POST /v1/radar/waves` and radar reports.
- **Public API (`api.js`):** `endSession(userId)`.
- **Waves (Stage 4, ADR 0066):** `POST /v1/radar/waves` always answers `200 {ok:true}`; it counts only for a person in the waver's current nearby result, within `RADAR_WAVES_PER_HOUR` (20) and `RADAR_WAVES_PER_DAY` (30) and once per person per week, through `matching.waveLike` (a like with `source='radar'`). One-sided waves are silent; a mutual wave is an ordinary match with the push "You matched on Radar". Reports use `POST /v1/reports` with `context:'radar'` and feed the weighted auto-restriction in safety (ADR 0071).
- **Depends on:** identity (consent), profiles (cards, campus cluster), safety (restrictions), matching (`waveLike`), discovery (`eligibleAmong`: the read check, preferences and dealbreakers). It reads `matching.active_matches_v` through its own role.
- **Events emitted:** `radar.anomaly.v1` (3 discarded implausible positions in 24 h; no position in it). Safety consumes it and restricts Radar for review.
- **Events consumed:** `user.radar_consent_withdrawn.v1`, `feature.restricted.v1`, `user.banned.v1`, `user.erasure_deferred.v1`, `user.deleted.v1` (each ends the session and removes the person from the live sets; withdrawal and deletion also delete settings and zones).
- **Tables owned:** schema `radar` (`settings`, `private_zones`). No position data in Postgres, ever; live cells are in Redis (`radar:*`, ADR 0065).
- **Job:** `radar.sweep` every minute (removes ended sessions from the GEO sets).

## Stage 3b (trilateration fix)

- `RADAR_OFFSET_M` (150): each target's cell centre is shifted by an HMAC(target, true cell, ISO week) offset before banding; same for every viewer and session (`adapters/crypto.js` `offset`, `domain/cell.js` `displace`, `isoWeek`).
- `RADAR_MAX_CELLS_PER_HOUR` (4) and `RADAR_MAX_CELLS_PER_DAY` (12): fixed windows from the first cell, keyed by person, so a session restart does not reset them. Exceeding either triggers a shadow freeze (hidden from others; own view stays on the last accepted cell, state `visible`).
- Swipe rule in `discovery.eligibleAmong`: excluded if the viewer swiped on the target (either way) or the target passed the viewer; a target who only liked the viewer stays visible (a wave back matches).
- **Client requirement (Stage 5):** after the visibility choice the consent flow offers a skippable "Mark where you live as a private zone".

## Stages 5 and 6 (clients, tests, load)

- **Clients:** hooks and the ping loop in `packages/features-core/src/radar`; web `apps/web/src/{pages,features,widgets}/radar`; mobile `apps/mobile/src/{pages,features,widgets}/radar`; strings in `packages/i18n` (`radar.*`, no numbers or maps).
- **Hidden is generic.** Position and session answers carry `state: off | visible | hidden` and nothing else; a private place, the shadow freeze and any other reason all read `hidden`.
- **Tests:** `test/modules/radar/*` (unit, integration, `invariants.integration.test.js` for Stages 1 to 4 together), `apps/web/e2e/radar.spec.js` (full flow with mocked geolocation), `apps/mobile/test/radar.test.js`, `packages/features-core/test/radar.test.js`.
- **Load:** `load/run-radar.sh` and `load/k6/radar-20k.js`; results in `docs/phases/phase-18-radar-completion-report.md`.
- **Runbook:** `docs/runbooks/radar.md` (kill switch, stalking reports, restrictions, Redis alert, sweeper, secret rotation).

## Phase 29 (Radar 2.0), Stage A: persistent presence (ADR 0132)

- **Radar ON is durable:** `radar.settings.enabled_at` (migration `20261225100000_radar_presence.sql`). `PUT /v1/radar/presence` turns it on or renews it, `DELETE` turns it off, `GET` reads `{on, live: waiting | visible | hidden | null, enabledUntil, visibility}`. It needs the consent, an explicit visibility other than `nobody`, no Radar restriction and a campus. Radar switches itself off `RADAR_ON_MAX_HOURS` (12) after it was turned on.
- **Presence follows positions:** each accepted `PUT /v1/radar/position` sets the live expiry to now + `RADAR_PRESENCE_TTL_SECONDS` (900), never past the 12-hour ceiling; the sweeper removes people whose phone went quiet. Closing the app does not remove anyone; the next position after a gap recreates the live record with a new session id. "Active now" means a position within `RADAR_ACTIVE_NOW_SECONDS` (180). The minimum interval between positions is `RADAR_PING_MIN_SECONDS` (45).
- **Off is immediate:** `enabled_at` is cleared first, then the GEO member, expiry entry, session record and cached result go before the answer. Any position while off, past the ceiling or with visibility `nobody` answers `409 RADAR_NOT_ACTIVE`, which tells the phone to stop its background task. Choosing `nobody`, a Radar restriction, a ban and deferred erasure also clear `enabled_at`.
- **Old clients:** `POST|GET|DELETE /v1/radar/session` now mean Radar on, status and off; the requested minutes are ignored and `endsAt` is the 12-hour ceiling. The shadow freeze is still never revealed (`live` stays `visible`).
- **Tests:** `test/modules/radar/presence.integration.test.js`.

## Phase 29, Stage C: Start Searching and the campus map (ADRs 0134, 0135)

- **Search:** `POST /v1/radar/search` returns `{state: waiting | visible | hidden, cards}`. It needs Radar ON and a visibility that shows the person (`409 RADAR_NOT_ACTIVE` otherwise: no invisible browsing), shares the nearby rate limit and computation, and has the same read-time eligibility, crowd rule, bands and angles. `GET /v1/radar/nearby` stays for older clients.
- **Search places, not positions, are capped:** walking no longer freezes anyone. The distinct places a person searches from are capped at `RADAR_MAX_CELLS_PER_HOUR` (4) and `RADAR_MAX_CELLS_PER_DAY` (12); over a cap, the search is made from the last allowed place (`radar:vantage:`), with eligibility still checked fresh. Keys `radar:sh:`, `radar:sd:`, `radar:vantage:` hold keyed cell tags and one cell, expire within 24 hours and are purged with the person.
- **Campus map:** staff-named areas in `radar.campus_areas` (migration `20261225110000_radar_campus_areas.sql`: name, geohash-6/7 cells, campus). `GET /v1/radar/map` returns every area with `activity: busy | very_busy | null` (null below `RADAR_MAP_MIN_PEOPLE` 5; `very_busy` at 15), cached per campus for `RADAR_MAP_REFRESH_SECONDS` (300) in `radar:map:`. It needs the consent and no restriction, not Radar ON; restricted people are not counted; counts never leave the server.
- **Staff:** `areasAdmin` on the radar api backs `GET /v1/admin/radar/areas` and `PUT|DELETE /v1/admin/radar/areas/{id}` (admin role), audited in the same transaction.
- **Tests:** `test/modules/radar/search-map.integration.test.js`; the place-cap tests in `abuse.integration.test.js`.

## Phase 29, Stage D: Like/Pass and Incoming Likes (ADR 0136)

- **Like or Pass:** `POST /v1/radar/swipes` `{swipeId, targetId, direction}` → `{matched, matchId}`. It counts only for someone the latest search showed (`radar:shown:`, replaced by each search, expires with presence) or someone whose Radar like is unanswered; anything else writes nothing and gets the plain answer. Likes go through matching's transaction (`source = 'radar'`, pair lock, block re-check, one match); passes are written at once and kept 180 days, so the person does not come back. Idempotent on `swipeId`; 60 per minute.
- **Incoming Likes:** `GET /v1/me/radar/likes` lists unanswered Radar likes newest first, with read-time eligibility (blocks both ways, active accounts, Radar restrictions, discovery rules, the card read check). No time, place or band; the cursor is sealed and bound to the viewer. Answer with the swipe route; Radar does not need to be on.
- **Waves** stay for older clients (a Radar like with the old always-the-same answer).
- **Push (Stage E):** a new Radar like that makes no match sends one generic "Someone liked you on Vouch" push (see the notifications README); waves stay silent.
- **Tests:** `test/modules/radar/likes.integration.test.js`, `like-push.integration.test.js`.
