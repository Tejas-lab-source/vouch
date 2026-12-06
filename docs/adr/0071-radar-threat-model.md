# ADR 0071: Radar threat model: stalking and trilateration (Phase 18)

Status: proposed (Phase 18 Start Plan).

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
6. **Slow, capped probing.** The server accepts a ping at most every 5 minutes (`RADAR_PING_MIN_SECONDS` = 300; faster pings return the current state), the viewer's result is computed from their last accepted cell, and a person may use at most `RADAR_MAX_CELLS_PER_HOUR` (8) distinct cells per hour. Over the cap, further moves are ignored and counted. A moving attacker gets at most 8 vantage points an hour, each a whole cell.
7. **Implausible movement is flagged.** Speed between two accepted pings is `max(0, d − accuracy₁ − accuracy₂) / Δt` using cell-centre distance; above `RADAR_MAX_SPEED_MPS` (30 m/s, about 108 km/h) the radar module emits `radar.anomaly.v1` (`implausible_speed`), and so does a person who hits the cell cap on 3 different hours in a day (`cell_cap_repeated`). Safety creates an automatic restriction pending admin review (ADR 0069). This catches teleporting between faked positions; it does not catch an attacker who fakes slow movement.
8. **Accuracy.** Pings worse than `RADAR_MAX_ACCURACY_M` (200) are refused with `RADAR_ACCURACY_TOO_LOW`, so a client cannot supply a deliberately vague position to widen the cell.
9. **Private zones** hide a person at home or in their hostel (ADR 0068). **Block** removes both people from each other's Radar within the same request (the block cache, ADR 0063's check), and ex-partners (C) can be blocked.
10. **Hide me now** ends the session and deletes the position immediately. Sessions end by themselves.
11. **Reports** from every card; three distinct reporters in 7 days auto-restrict (ADR 0069).
12. **Per-user rate limits** on nearby (`RADAR_NEARBY_PER_MINUTE`, 12) and band changes, using `platform/rate-limit.js` (limits are counted before the work is done).

## Residual risk (stated plainly)

- **Boundary tracing.** An attacker who fakes a slow walk can find where a band edge falls and so locate a stationary person to about one cell (150 m) after several hours of vantage points, if the person stays put and there is a crowd. Mitigations 5 to 7 make it slow, visible (restriction) and impossible for a lone person to confirm "very close"; they do not make it impossible. A 150 m cell in a hostel block does not identify a room. This is why Radar is verified-only, consent-first and reportable, and why the lawyer and the owner decide the launch.
- **A person who stays still near a place a stalker also knows** is identifiable by context (a canteen at lunch). That is true of being in public, with or without Radar.
- **A compromised server** holds only cell centres of people in a live session (Redis), no history.

## Simulation in tests (the attacker the spec describes)

An invariant test places one target and an attacker; the attacker walks a grid pattern within the allowed pings and cell caps and records every band. The test asserts that (a) the attacker's best estimate is never narrower than the band edge resolution (a region of at least about 150 m), (b) after the cap, further movement gives no new information, (c) a lone target is never reported `very_close`, and (d) a teleporting attacker is restricted.

## Consequences

- Config under `RADAR_*` env vars, all validated in `packages/contracts/src/env.js`.
- The runbook (`docs/runbooks/radar.md`) says how admins review the anomaly queue and when to lift a restriction.
