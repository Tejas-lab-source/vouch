# ADR 0135: Radar 2.0 — campus activity map

Status: accepted — owner approved (Phase 29 Start Plan, D5a, D6a, 2026-12-25).

## Decision

- **Areas are named by staff** in the admin console: a name and a set of geohash-6 /
  geohash-7 cells per campus cluster (`radar.campus_areas`). They are public places, not
  personal data.
- **Activity, not people.** `GET /v1/radar/map` returns, per area, only a level: `busy`
  (5–14 people present) or `very_busy` (15+). Areas with fewer than `RADAR_MAP_MIN_PEOPLE` (5)
  are omitted. Counts never leave the server.
- **Same for everyone, slow to change.** Levels are computed per cluster from live presence
  (visible, not hidden, not frozen) and cached for `RADAR_MAP_REFRESH_SECONDS` (300), so
  refreshing or comparing viewers reveals nothing about one person.
- **Cards carry no area.** A search card keeps only the band and the HMAC angle.
- **Rendering:** a schematic map drawn with `react-native-svg` (already a dependency) from the
  areas' shapes; no map SDK, no API key, nothing sent to a map provider. The person's own
  position is never drawn from server data.
