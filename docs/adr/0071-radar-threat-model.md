# ADR 0071: Radar threat model: stalking and trilateration (Phase 18)

Status: accepted (owner, 2026-12-06, "Approved: start Phase 18" with the changes listed under "Owner changes").

## Assets and attackers

- **Asset:** where a student is, now. **Harm:** being found by someone they do not want to meet.
- **A: a curious or obsessive student** using the app normally (watches who is near, comes back often).
- **B: a stalker** who wants to find one named person and is willing to fake their own position, make extra accounts and walk around.
- **C: an abusive ex** (blocked, or hidden by private zone), who knows the person's habits.

## Mitigations (and what each one defeats)

1. **Opt-in, mutual, symmetrical, time-boxed** (ADR 0067). Both people must have Radar on and allow each other. A is limited to people who chose to be seen.
2. **Verified, campus-bound.** Only active, verified students of the same campus cluster appear (ADR 0063's read check). B needs a real account and risks a ban.
3. **No numbers.** Three bands, a random-looking angle (ADR 0064). Nothing to measure.
4. **A coarse grid** about 150 m, positions snapped immediately (ADR 0064). The best case for B is about the cell.
5. **Crowd rule.** A lone person is never "very close" (ADR 0064). B cannot confirm one person inside 250 m.
6. **Slow, capped probing.** The server accepts a ping at most every 5 minutes (`RADAR_PING_MIN_SECONDS` = 300; faster pings return the current state), and the viewer's result is computed from their last accepted cell. A person may use at most `RADAR_MAX_CELLS_PER_HOUR` (4) distinct cells in an hour **and** at most `RADAR_MAX_CELLS_PER_DAY` (12) distinct cells in 24 hours (Stage 3b; the first version allowed 8 an hour and no daily limit; the owner lowered the daily default from 16 to 12 and accepted the residual below).
   - Both windows are **fixed windows that start at the person's first cell** (not rolling), so a person who crosses the limit is frozen until that window ends: the rest of the hour for the hourly limit, the rest of the 24 hours for the daily one (the longer of the two applies). A restart of the session (stop and start, or a new device) does not reset either window or the freeze, because they are keyed by person, not by session.
   - **The freeze is a shadow freeze (Stage 3b).** From others' point of view the frozen person is hidden: removed from the GEO index, so nobody sees them. From the frozen person's own point of view nothing visibly changes: new pings are ignored, their state still reads `visible`, and their `nearby` keeps returning cards from the last accepted cell. This is deliberate. A visible "paused" state would tell an attacker exactly when the budget is spent and which pings still count; and a frozen attacker who is still shown cards from the frozen cell learns nothing new, because they cannot move the viewpoint. The cost to an honest person who really moved a lot is that Radar stops finding new people until the window ends, and the app says nothing specific. **This alone never restricts the account.**
     6a. **A keyed positional offset (Stage 3b).** Before any band is computed, the target's cell centre is shifted by up to `RADAR_OFFSET_M` (150 m) in a direction and distance derived from `HMAC(secret, target, target's true cell, ISO week)`. The offset is the same for every viewer and in every session, and it changes only when the target's true cell changes or the ISO week rolls over, so it cannot be averaged out by looking again, by restarting sessions, or by using a second account. It does not need to hide the person from nearby people (the band is still true to about a cell); it stops many vantage points from converging on the true cell.
7. **Implausible movement discards the ping.** Speed between two accepted pings is `max(0, d − accuracy₁ − accuracy₂) / Δt` using cell-centre distance. Above `RADAR_MAX_SPEED_MPS` (30 m/s, about 108 km/h) that **ping is discarded** (the previous position stays, nothing is updated) and counted. **Only after `RADAR_ANOMALY_RESTRICT_COUNT` (3) discarded pings within 24 hours** does the radar module emit `radar.anomaly.v1` (`implausible_speed`, no position in it), and safety creates an automatic restriction that waits in the admin review queue (ADR 0069). This catches teleporting between faked positions; it does not catch an attacker who fakes slow movement.
8. **Accuracy.** Pings worse than `RADAR_MAX_ACCURACY_M` (200) are refused with `RADAR_ACCURACY_TOO_LOW`, so a client cannot supply a deliberately vague position to widen the cell.
9. **Private zones** hide a person at home or in their hostel (ADR 0068). **Block** removes both people from each other's Radar within the same request (the block cache, ADR 0063's check), and ex-partners (C) can be blocked.
10. **Hide me now** ends the session and deletes the position immediately. Sessions end by themselves.
11. **Reports** from every card (`POST /v1/reports` with `context: 'radar'`, Stage 4). The report holds the same evidence card as a profile report and **never a position or a distance**. Reports are weighted by the reporter's standing (`safety.reporter_standing`: a wrongful report takes off half, two take off all; new or limited reporters count nothing), each reporter counts once, and coordinated reporters (the burst detector) never restrict. When the weights reach `RADAR_AUTORESTRICT_REPORTS` (3) within `RADAR_AUTORESTRICT_DAYS` (7), safety restricts Radar automatically and the restriction waits in the admin review queue (ADR 0069). A Radar report never hides the profile.
12. **Per-user rate limits** on nearby (`RADAR_NEARBY_PER_MINUTE`, 12) and band changes, using `platform/rate-limit.js` (limits are counted before the work is done).

## Residual risk (stated plainly)

- **Accepted by the owner (2026-12-06): a residual of about 300 m after a day, the same resolution the very_close band gives any legitimate nearby user.**
- **Trilateration, measured.** The simulation (see below) uses an adaptive attacker who picks each next vantage point to shrink the set of cells that fit everything seen so far. Before the offset, such an attacker pinned a lone target to one cell in about 8 to 10 observations. With the offset and the Stage 3b caps, the **worst case over five different targets** is, in candidate cells (a cell is about 137 m):

  | Observations | Lone target | Crowd of 3  | Range seen over targets |
  | ------------ | ----------- | ----------- | ----------------------- |
  | 4            | at least 54 | at least 17 | 17 to 451               |
  | 8            | at least 8  | at least 6  | 6 to 230                |
  | 12           | at least 6  | at least 3  | 3 to 20                 |
  | 16           | at least 2  | at least 3  | 2 to 10                 |
  | 24           | at least 2  | at least 3  | 2 to 10                 |

  One observation is one distinct cell visited, so these map to the caps like this (the attacker needs about 5 minutes between pings, which is not the limit):
  - **One account:** 1 hour gives 4 observations; 6 hours gives 12 (the daily cap binds); 24 hours also gives 12. So a lone target is narrowed to **tens to hundreds of cells after 1 hour and to a handful (6 or more in the worst case) after 6 or 24 hours**; a crowd of 3, to 17 or more after 1 hour and 3 or more after 6 and 24 hours.
  - **Two colluding accounts** double the budget: 8 observations after 1 hour (lone worst case 8 or more, crowd 6 or more) and 24 after 6 and 24 hours (lone 2, crowd 3). The offset is the same for both accounts, so collusion adds vantage points, not independent noise, and the numbers stop improving.
  - **What the attacker recovers is the shifted position.** The true cell is anywhere within `RADAR_OFFSET_M` (150 m) of it, so even a fully converged attacker has a disc about 300 m across (a few cells) for a person who stays put, and for the week. A person who moves to a new cell gets a new offset and the attacker starts again.
  - **So the honest conclusion:** a patient attacker with a verified account (or two) can locate a stationary person to within a few hundred metres within a day. They cannot place them in a building or room, and each step is slow, visible to us (the speed check, the anomaly queue and reports) and bannable. The offset raised the cost; it did not remove the risk. A bigger `RADAR_OFFSET_M` costs honesty of the bands for nearby people (the shown band can be a step off for someone about 150 m away).

- **Boundary tracing.** An attacker who fakes a slow walk can find where a band edge falls. The offset blurs this by up to 150 m; the caps limit it to 12 vantage points a day per account. A 150 m cell in a hostel block does not identify a room. This is why Radar is verified-only, consent-first and reportable, and why the lawyer and the owner decide the launch.
- **Frozen viewers still see cards from the frozen cell** (shadow freeze). That is a feature: it shows them nothing they could not see from that cell before.
- **Fixed windows can be gamed at their edges.** A person can use 4 cells at the end of one hour window and 4 at the start of the next. The daily cap bounds that to 12 a day.
- **A person who stays still near a place a stalker also knows** is identifiable by context (a canteen at lunch). That is true of being in public, with or without Radar.
- **A compromised server** holds only cell centres of people in a live session (Redis), no history. The offset secret (`RADAR_ANGLE_SECRET`, which keys the offset and the card order) must be kept apart from the database; with it, an attacker could undo the offset for the week.
- **Home location is not hidden by default.** The Radar consent flow, after the visibility choice, asks (skippable) "Mark where you live as a private zone" (a client requirement for Stage 5). A person who skips it can still add zones later in settings.

## Simulation in tests (the attacker the spec describes)

An invariant test places one target and an attacker; the attacker walks a grid pattern within the allowed pings and cell caps and records every band. The test asserts that (a) the attacker's best estimate is never narrower than the band edge resolution (a region of at least about 150 m), (b) after the cap, further movement gives no new information, (c) a lone target is never reported `very_close`, and (d) a teleporting attacker's pings are discarded and, after three in a day, the account is restricted pending review, and (e) the person who exceeds a cell cap is hidden from others for the rest of that window and not restricted.

Stage 3b extends it with the offset: an adaptive greedy attacker (91 sampled offsets per cell, five targets, a lone target and a crowd of 3) and test floors set to the numbers in the table above. The tests fail if a change to the offset, the caps or the banding makes the attacker converge faster than those floors. Integration tests show that two viewers, and the same viewers after the targets restart their sessions, see identical bands; and that the daily cap freezes for longer than an hour.

## Consequences

- Config under `RADAR_*` env vars, all validated in `packages/contracts/src/env.js`.
- The runbook (`docs/runbooks/radar.md`) says how admins review the anomaly queue and when to lift a restriction.

## As built (Stage 6)

Status: accepted; final numbers.

- The final configuration is `RADAR_OFFSET_M` 150, 4 distinct cells per hour and 12 per 24 hours (fixed windows from the first cell, keyed per person, not reset by a restart). Worst case over five targets, error left to an attacker after combining all observations (metres):

  | Observations | Lone viewer (no crowd) | With the crowd rule |
  | ------------ | ---------------------- | ------------------- |
  | 4            | at least 54            | at least 17         |
  | 8            | at least 8             | at least 6          |
  | 12           | at least 6             | at least 3          |
  | 16           | at least 2             | at least 3          |
  | 24           | at least 2             | at least 3          |

  The residual is about a 300 m disc after a day, which the owner accepted for v1: it is the resolution the `very_close` band already gives any legitimate nearby user.

- Shadow freeze, anomaly restriction, wave non-oracle, the swipe rule and weighted reports behave as written; `invariants.integration.test.js` runs them together with the default settings.

## Note (test determinism)

The hourly and daily cell counts are HyperLogLogs. For a handful of tags they are exact, except when two tags fall in the same one of 16384 registers (about 1 in 1600 for five tags): the count is then one short and a freeze comes one position late. That is acceptable for the product (the limit is approximate by design) but a test that walks exactly to the limit must not depend on it. `apps/api/test/modules/radar/helpers.js` (`radarUserWithExactCells`, `cellsCountedExactly`) computes the keyed tags with the same code as the app, using fixed test secrets, and picks a user whose tags count exactly. This replaced a flake seen once in CI (`abuse.integration.test.js`, "freezes the person").
