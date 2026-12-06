# Phase 18 completion report: Vouch Radar v1

Status: **Report sent. Waiting for "Approved: Phase 18".** Branch `claude/lucid-rubin-foq2uj`. Not merged to `main`.

## What was built (Stages 5 and 6)

- **Shared hooks and i18n** (`packages/features-core/src/radar`): ping loop (foreground only, never faster than 5 minutes), view-state machine, error kinds, geometry, countdown.
- **Web:** consent and first-use wizard, Radar screen (bands, list or radar view, filters, countdown, Stop, "Hide me now", person sheet with wave, block and report), settings (visibility, private zones, withdraw consent), `/radar` route behind `radar.v1`.
- **Mobile:** the same screens with `expo-location` in the foreground only; a CI check (`check:location`) fails if background location appears in the config or native files.
- **Admin:** `radar.v1` shows in the flags list even before it is stored; restriction review and restriction panels work end to end.
- **Monitoring:** Sentry and monitoring events scrub lat/lng pairs.
- **Tests:** Playwright e2e with mocked geolocation, API invariants run, mobile tests, load test.
- **Docs:** ADRs 0064 to 0071 updated with "As built" sections (all accepted), privacy notice draft, runbook, README, DESIGN, ARCHITECTURE, ROADMAP, PROGRESS.

## Test counts

| Suite                     | Result                           |
| ------------------------- | -------------------------------- |
| API (vitest)              | 889 passed, 13 skipped           |
| Contracts                 | 1155 passed                      |
| features-core             | 77 passed                        |
| Web unit / mobile / admin | 8 / 13 / 6 passed                |
| Web e2e (Playwright)      | 20 passed                        |
| typecheck, lint, format   | clean                            |
| contracts:check / diff    | up to date / no breaking change  |
| Web initial JS            | 178.3 KB gzipped (budget 200 KB) |

## Load test (k6, 2,000 active students, one 4 vCPU box)

See `docs/runbooks/radar.md`, "Load test results". Summary: ping p95 392 ms; nearby p95 788 ms steady and 1039 ms in a burst; wave p95 839 ms. **The 800 ms target is met for ping, is at the edge for steady nearby, and is missed under burst and (narrowly) for wave on this single-box setup.** The API was about 85% idle, so the tail is box contention, not application work; a 20,000-student run was **not** measured. Redis: about 4.4 KB per active student for radar keys (the `radar:near` snapshot is 3.3 KB, above the planned 0.9 KB), which extrapolates to about 90 MB at 20,000 active, against the 70% alert at 179 MB. That is an estimate.

## Trilateration (final numbers, ADR 0071)

Worst case over five targets, candidate cells (a cell is about 137 m): 4 observations: lone 54, crowd of 3: 17. 8: 8 / 6. 12: 6 / 3. 16 and 24: 2 / 3. Caps: 4 cells an hour, 12 a day per account. A patient attacker (one or two verified accounts) can locate a stationary person to within about 300 m in a day. They cannot place a person in a building. The offset raised the cost; it did not remove the risk.

## Assumptions (decisions I made, all reversible)

1. Consent is posted at the end of the wizard together with visibility, the optional private zone and the session start.
2. The default session length is a client-side preference.
3. Only the first liker gets the radar-match push (your Stage 4 decision); the second person sees it on screen.
4. Test-only `REPORT_BURST_LINKED=50` so test accounts made together are not treated as brigading.
5. The e2e stack sets `RADAR_ENABLED=true` and `RADAR_PING_MIN_SECONDS=0`; the restricted-state e2e inserts the restriction directly in the database.
6. The load test uses `RADAR_PING_MIN_SECONDS=0` with k6 spacing pings 5 minutes apart; it is a single-machine host-process arrangement.
7. The admin flags list shows a virtual `radar.v1` row (off) when none is stored.
8. The support contact comes from the `SUPPORT_EMAIL` env var (default placeholder `support@vouch.example`), served by `GET /v1/config` and shown on the web `/safety/help` page and in the mobile Radar "restricted" state. Production refuses to start with Radar on and a placeholder address.
9. `RADAR_ENABLED` is `false` by default everywhere (`.env.example`, `render.yaml`). Only local dev setup (documented), the test configs and the e2e stack turn it on.
10. The privacy notice is a draft in `docs/legal`; `PRIVACY_NOTICE_VERSION` was not changed.

## Known limitations and residual risks

- Residual location precision for a patient attacker: about 300 m (above); visible to us through the speed check, anomaly queue and reports.
- The 800 ms p95 target is not shown under burst on the test box; no 20,000-student run; Redis at 20,000 is extrapolated.
- `expo-location` was bundle-checked and unit-tested but **not run on a real device or simulator**.
- Browser geolocation accuracy varies; low accuracy is refused with a generic message.
- Raw positions are never logged or stored, but Sentry scrubbing only matches lat/lng pairs written as numbers.
- Unrelated: tasks P15.6 (deploy) and P17.6 remain open from earlier phases.

## What you must do before turning `radar.v1` on

1. Have a lawyer review `docs/legal/privacy-notice-radar-draft.md`, then publish it. Bump `PRIVACY_NOTICE_VERSION` only if the lawyer says a global re-acceptance is needed; otherwise rely on the separate Radar consent (bump `RADAR_CONSENT_VERSION` if the Radar text changes). I changed neither.
2. Set the production secrets `RADAR_ANGLE_SECRET` and the other Radar secrets (see `docs/runbooks/radar.md`, "Rotating the Radar secrets").
3. Set `SUPPORT_EMAIL` in Render to a real, monitored address and check the safety-help page shows it.
4. Test on real iOS and Android devices (foreground permission prompt, denied and while-in-use cases).
5. Turn `radar.v1` on for a **beta allowlist only**, watch `vouch_redis_memory_ratio`, nearby p95 and the restriction review queue, and keep the kill switch ready.
6. Decide whether the 800 ms burst result needs a second API instance before wider rollout.
