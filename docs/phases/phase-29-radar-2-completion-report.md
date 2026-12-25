## Phase 29 — Vouch Radar 2.0: Completion Report

**Summary:** Radar now stays on until the student switches it off (at most 12 hours). The phone keeps sending an
approximate position about once a minute, also with the app closed, so the student stays findable. Finding people
is a separate **Start Searching** with Like/Pass cards. A Radar like appears only in the liked person's Matches
("Liked you on Radar"), plus one generic push, and a like back is a normal match. A campus activity map shows only
how busy staff-named areas are. Everything is behind `radar.v1`, which stays **off in production** (D9).
**Background location has not been tested on a real phone yet.**

Branch `claude/lucid-rubin-foq2uj`. Owner approval "Approve with defaults" (D1–D10 as recommended), recorded as
"Approved: start Phase 29" (`docs/PROGRESS.md`, "Phase 29 run"). Plan and checklist: `docs/radar-2-implementation.md`.

### Commits

| Stage                   | Commit      | Summary                                                                                      |
| ----------------------- | ----------- | -------------------------------------------------------------------------------------------- |
| 29.0 Housekeeping       | `3f4f105`   | Lockfile repair (`expo-task-manager`), roadmap entry, ADRs 0132–0137, checklist              |
| 29A Presence backend    | `4c3b244`   | `GET/PUT/DELETE /v1/radar/presence`, 15-minute TTL, 12-hour auto-off, off clears at once     |
| 29B Background location | `13c9802`   | expo-location task (~60 s / 50 m), Android foreground notification, iOS "Always", stop rules |
| 29C Search and map      | `ed34085`   | `POST /v1/radar/search`, search-place caps, `radar.campus_areas`, `GET /v1/radar/map`        |
| 29D Likes               | `9b6c705`   | `POST /v1/radar/swipes`, `GET /v1/me/radar/likes`, one match, passes kept 180 days           |
| 29E Like push           | `999e5e0`   | "Someone liked you on Vouch", one per pair, preference and quiet hours                       |
| 29F UI                  | `bfea9b5`   | Mobile, web and admin screens; consent `2026-12-radar-draft-2` (en + hi); legal draft        |
| 29G Hardening           | this commit | A/B scenario, invariant, web e2e, two client fixes, k6 2.0 mode, runbook, device notes, docs |

### Completion criteria

- [x] Radar stays on until switched off or 12 hours. Evidence: `test/modules/radar/presence.integration.test.js`
      (29A). Also the new `scenario.integration.test.js`, which asserts `enabledUntil` is about 12 h and that a
      position after OFF is refused.
- [x] Discoverable with the app closed (server side). The scenario sends positions with nothing else called, and B
      still finds A. **Not yet shown on a phone** (see unmet criteria).
- [x] Start Searching is explicit, with nothing on screen before it. Evidence: `search-map.integration.test.js`,
      the scenario, and the web e2e step 3.
- [x] Like/Pass, Incoming Likes, one match on a like back, passes kept 180 days. Evidence:
      `likes.integration.test.js`, the scenario steps 4–6, invariant "simultaneous mutual Radar likes make exactly one
      match per pair (20 pairs)", and web e2e step 4.
- [x] Generic like push, never twice, none for a matching like. Evidence: `like-push.integration.test.js`, scenario
      step 4.
- [x] Campus map shows only levels of named areas, never a person. Evidence: `search-map.integration.test.js`, web
      e2e step 2 ("Library: Quiet"), i18n test (the word "map" appears only in `radar.map.*` and says "never shows
      people").
- [x] No raw position stored or returned. Evidence: the scenario scans every response, push and Redis value for the
      sent coordinates. The Radar invariant scan now also covers `radar.campus_areas` and `notifications.deliveries`.
- [x] Consent, withdraw, restricted, denied and hidden states on web. Evidence: web e2e steps 1 and 6–9.
- [x] Load with positions every 60 s: met, at reduced scale. See "Performance".
- [ ] **Device test (29B checkpoint).** You deferred it. It needs an EAS development build on Android and iOS; steps
      are in `docs/radar-2-device-test.md`.
- [ ] **Store declarations and lawyer review.** These are owner steps, listed under "Known issues and risks".

### What was built in 29G

- `apps/api/test/modules/radar/scenario.integration.test.js` (new): two people through the public API, step by step.
  A turns Radar on (state goes waiting → visible), then "closes the app" (positions only). B turns on and
  searches; B likes A. A gets one generic push and sees B in Incoming Likes. A likes back, making one match, and B
  gets the match push. A sends a chat message, which B reads. A turns off and is gone from B's next search, and a
  late position is refused. Finally the test scans responses, pushes and Redis for the raw coordinates.
- `apps/api/test/modules/radar/invariants.integration.test.js`: new test for simultaneous mutual Radar likes
  (20 pairs; one match row per pair, both answers 200), and turning presence off removes everyone from search. The
  raw-position scan now also covers `radar.campus_areas` and `notifications.deliveries`.
- `apps/web/e2e/radar.spec.js` rewritten for Radar 2.0:
  - consent explainer (draft-2 wording), visibility, permission, zone, "I agree", then the switch is on
  - findable state and time left, the campus map with a staff-named area
  - search card with a band and no distance, Like, deck done
  - "Liked you on Radar" in Matches, like back, one match moment, chat; B gets the match moment over the socket
  - OFF, B's next search is empty
  - hidden (private zone), restricted (support link), permission denied, withdraw consent
- **Client fixes the e2e found:**
  1. Liking back the last Incoming Like emptied the list, and the widget returned early, dropping the "It is a
     match" dialog. This affected web and mobile.
  2. The app-wide match moment (opened by the `match.new` socket event) opened on top of Radar's own dialog, so one
     match showed two dialogs.

  Radar now opens the app's one match moment (`useShowMatch`, shared with the deck and the socket), which shows
  each match once. The Radar-only `RadarMatchModal`, `RadarMatchSheet` and `radar.match.*` strings were removed.
  Regression test: `apps/web/test/radar-likes.test.jsx`, which fails without the fix.

- **Restricted message while off:** the campus map refuses restricted accounts, and the home state now uses that
  answer (web and mobile). A restricted student is told so on opening Radar, not only when trying to turn it on.
- `load/k6/radar-20k.js` and `load/run-radar.sh` got a `RADAR2=1` mode:
  - turn on with `PUT /v1/radar/presence`
  - a position every 60 s
  - Start Searching and the campus map every 5 minutes
  - Radar likes from the latest search
  - a burst of searches
- Docs:
  - `docs/runbooks/radar.md`: Radar 2.0 overview (keys, TTLs, naming campus areas, auto-off, old routes kept),
    sanity checks, load results.
  - `docs/radar-2-device-test.md`: the final screens, EAS profiles, store submissions.
  - ADR 0136 implementation note.
  - `CHANGELOG.md`, `docs/PROGRESS.md`, checklist ticked.
  - The legal draft (`docs/legal/privacy-notice-radar-draft.md`, updated in 29F) needed no change in 29G.

### Tests and validation (all run in this session, Docker for the API)

| Check                                                                                                                                                              | Result                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| API: radar (all), matching, notifications, admin, phase10 scenario, phase14 privacy, phase27, platform radar-privacy / db-kernel / boot / deploy-scripts / grafana | **36 files, 281/281 pass**                      |
| Radar scenario + invariants (after the last test edits)                                                                                                            | 4/4 pass                                        |
| Web e2e `e2e/radar.spec.js` (full stack: API, worker, Postgres, Redis, built web, admin)                                                                           | **1/1 pass** (26 s)                             |
| features-core / web / mobile / admin / i18n / contracts unit tests                                                                                                 | 146 / 69 / 62 / 21 / 28 / 2055 pass             |
| `pnpm lint` (0 warnings), `typecheck`, `format:check`, `check:boundaries`, `check:secrets`                                                                         | all clean                                       |
| `contracts:generate`, `contracts:check`, `contracts:diff`                                                                                                          | clean (no contract change in 29G)               |
| `pnpm --filter @vouch/mobile check:location`                                                                                                                       | "Radar background location exactly as intended" |
| Mobile `expo export` (Android + iOS)                                                                                                                               | builds                                          |
| Migrations on a fresh database (load stack)                                                                                                                        | 117 ran                                         |
| Web build and size                                                                                                                                                 | 195.4 KB of 200 KB initial JS                   |
| Admin build                                                                                                                                                        | builds                                          |

Only the Radar web e2e was run, not the full web e2e suite. The 29G changes touch only Radar screens, the Radar
lazy part in Matches, and Radar strings.

### Performance

`RADAR2=1 SEED_USERS=2000 SEED_CLUSTERS=2 load/run-radar.sh 120 1000`: 1,000 students ON in two campuses, on one
4 vCPU box (API, worker, Postgres, Redis and k6 together).

| Route                 | Count | p50     | p95    |
| --------------------- | ----- | ------- | ------ |
| turn on               | 1,000 | 172 ms  | 339 ms |
| position (every 60 s) | 3,001 | 7.8 ms  | 153 ms |
| search (steady)       | 400   | 22.9 ms | 39 ms  |
| search (burst)        | 171   | 20.4 ms | 30 ms  |
| Radar like            | 201   | 8.0 ms  | 18 ms  |
| campus map            | 400   | 6.1 ms  | 12 ms  |

- 5,374 requests, 0 errors, 0 failed checks, no sheds. All thresholds (p95 < 800 ms, zero errors) held.
- Redis: 13.4 MB in total after the run, about 5.5 KB of Radar keys per active student. That extrapolates to
  roughly 110 MB for 20,000 active students, which is an estimate, not a measurement.
- Not measured: the full 20,000-student scale.

### Decisions made

- ADRs 0132 (presence), 0133 (background location), 0134 (search and limits), 0135 (campus map), 0136 (likes and
  Incoming Likes, with a 29G note on the shared match moment), 0137 (consent and retention).

### Deviations from the roadmap

- The device-test checkpoint after 29B was deferred by you, so 29C–29G went ahead without it.
- In 29G the Radar-only match dialog was replaced by the app's existing match moment. This fixes the double dialog
  the e2e found; there is no new behaviour, and nothing changed on the server or in the contracts.

### Known issues and risks

- **Background location is unverified on phones.** iOS may slow updates for a phone that sits still. If the OS
  stops the app, the student drops off within 15 minutes, which is private by design.
- **Before `radar.v1` can be on in production:**
  - lawyer review of the draft-2 consent and notice
  - Google Play background-location declaration (with a video)
  - App Store review notes
  - campus areas named by staff
  - the beta allowlist first (runbook)
- Redis headroom at 20,000 active is an extrapolation. Watch `vouch_redis_memory_ratio`.
- Web initial JS is 195.4 KB of the 200 KB budget, which leaves little room for future features.
- The Radar 1 routes (session, nearby, waves) stay for older app versions. Remove them once the minimum app version
  is past Phase 29.

### Suggested follow-ups (not done, need approval)

- Remove the Radar 1 routes and the `radar:near` snapshot once old app versions are gone. This would also cut the
  largest Radar Redis key family.
- A load run at a larger scale on separate machines before widening the beta.
- An optimistic Radar switch on web (it now flips once the server confirms).

### How you can check it yourself

```bash
pnpm --filter @vouch/api exec vitest run test/modules/radar
```

```bash
pnpm --filter @vouch/web e2e e2e/radar.spec.js
```

```bash
pnpm --filter @vouch/mobile check:location
```

```bash
RADAR2=1 SEED_USERS=2000 SEED_CLUSTERS=2 load/run-radar.sh 120 1000
```

On phones: `docs/radar-2-device-test.md`.

**Pull request:** linked in the report message · Branch: `claude/lucid-rubin-foq2uj`
