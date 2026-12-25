# ADR 0134: Radar 2.0 — explicit search, and movement limits on the searcher

Status: accepted — owner approved (Phase 29 Start Plan, 2026-12-25). Amends ADR 0071.

## Decision

- **Being discoverable and searching are separate.** Radar ON lets others find you; _Start
  Searching_ (`POST /v1/radar/search`) is an explicit action that returns the nearby list. It
  needs Radar ON and a live, non-hidden presence with a cell (symmetry, ADR 0067: no invisible
  browsing).
- **Distinct-cell limits move from positions to searches.** ADR 0071 capped the distinct cells
  a person could _send_ per hour (4) and day (12) to stop someone pinpointing a target by
  searching from several places. With a position every minute, a student walking across campus
  would be frozen within minutes, and a moving target gives an attacker nothing. The caps now
  count the distinct cells a person _searches from_ (`RADAR_MAX_SEARCH_CELLS_PER_HOUR` 4,
  `..._PER_DAY` 12); over a cap, the search answers with the last result for that person
  (no new information), never an error that confirms anything.
- **Kept:** the speed check and anomaly restriction on positions, the stable keyed offset, the
  crowd rule, the bands, the HMAC angle, the search rate limit, read-time eligibility.
- **Positions:** accepted at most every `RADAR_PING_MIN_SECONDS` (now default 45).

## Implementation note (29C)

- The existing `RADAR_MAX_CELLS_PER_HOUR` (4) and `RADAR_MAX_CELLS_PER_DAY` (12) are reused for
  the search caps instead of new names, so deployed configuration keeps working; their
  descriptions now say they count places searched from.
- `GET /v1/radar/nearby`, `POST /v1/radar/search` and waves share one computation and therefore
  one set of caps. A new place is allowed only while both counts are below their caps (an atomic
  Lua check over keyed cell tags, `radar:sh:` 1 h / `radar:sd:` 24 h); a place already used is
  always allowed. Over a cap, the search is made from the last allowed place (`radar:vantage:`,
  24 h) with eligibility checked fresh, rather than replaying an old answer: blocks,
  restrictions and people leaving still apply at once, and the answer tells nothing new about
  where anyone is. The metric `vouch_radar_search_capped_total` counts it; the client is told
  nothing.
- Positions are no longer frozen for moving; the old freeze check is kept (it still applies to a
  freeze set before this stage, until it expires).
