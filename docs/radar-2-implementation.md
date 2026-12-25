# Vouch Radar 2.0 — implementation checklist (Phase 29)

Owner approval: 2026-12-25, "Approve with defaults" (recorded as "Approved: start Phase 29"),
decisions D1–D10 as recommended in the Start Plan (see `docs/PROGRESS.md`, Phase 29 run).
Decisions are recorded in ADRs 0132–0137. Branch `claude/lucid-rubin-foq2uj`.

Legend: `[x]` done and verified, `[ ]` not done yet.

## 29.0 Housekeeping

- [x] `expo-task-manager` pinned to 58.0.16; `pnpm-lock.yaml` updated (frozen install passes)
- [x] Roadmap entry, PROGRESS row and run section
- [x] ADRs 0132 (presence), 0133 (background location), 0134 (search and movement limits),
      0135 (campus map), 0136 (likes, Incoming Likes), 0137 (consent and retention)

## 29A Persistent presence (backend)

- [x] `radar.settings.enabled_at` (expand-only migration, reversible)
- [x] Env: `RADAR_PRESENCE_TTL_SECONDS` 900, `RADAR_ACTIVE_NOW_SECONDS` 180,
      `RADAR_ON_MAX_HOURS` 12, `RADAR_PING_MIN_SECONDS` 45 (search cell caps move to 29C)
- [x] `PUT|DELETE|GET /v1/radar/presence`; `PUT /v1/radar/position` needs Radar ON
- [x] Expiry = last position + TTL; ceiling at 12 hours; OFF purges Redis in one MULTI
- [x] Session endpoints mapped onto presence for older clients
- [x] Consumers (restriction, ban, erasure deferred) and visibility `nobody` also clear
      `enabled_at`; consent withdrawal and deletion already delete the row
- [x] Tests: on creates presence, off removes it at once, position refreshes TTL, expired
      presence not discoverable, closing the app does not delete presence, ceiling, refused
      position after off (`presence.integration.test.js`, 8 tests)

## 29B Mobile background location

- [x] Module-scope task `apps/mobile/src/app/radar-task.js`, imported first by the root layout
- [x] Two-step permission (while using, then always) with an explanation first
      (`features/radar/useRadarBackground.js`; "Only while open" keeps Radar foreground-only)
- [x] Android foreground service notification "Radar is on" (no Turn off button: expo-location
      offers none, tapping opens Vouch; ADR 0133 note); iOS background mode, no auto-pause
- [x] Shared session (`getServices()` singleton, single-flight refresh in api-client); one send in
      flight; stop on not active / restricted / no consent / signed out; sync with the server on
      every signed-in app start (`app/RadarBackgroundSync.jsx`)
- [x] `scripts/check-location-permissions.js` requires exactly the intended settings and texts
- [x] Unit tests for the task handler (mocked Expo modules) and the sender
- [x] Device test guide: `docs/radar-2-device-test.md`
- [ ] **Checkpoint: owner device test on an EAS development build**

## 29C Start Searching and campus map

- [x] `POST /v1/radar/search` (needs Radar ON + live presence), caps on searched cells
- [x] `radar.campus_areas` + admin API (the admin panel UI is in 29F); `GET /v1/radar/map`
      (levels, ≥5 people, 5-minute cache)
- [x] Tests: search requires ON, visibility, blocks, restrictions, private zones, crowd rule,
      no coordinates in any response, map threshold and caching

## 29D Likes

- [x] `POST /v1/radar/swipes` (Like/Pass, only targets in the latest search)
- [x] `GET /v1/me/radar/likes` (paged, eligible only), like back / pass
- [x] Radar passes kept 180 days
- [x] Tests: likes persist, mutual likes make one match, duplicates idempotent, passed people do
      not return, blocked/ineligible likers hidden

## 29E Notifications

- [x] `radar.like` push (generic text, dedupe per liker/target, quiet hours, preferences)
- [x] Tests: no duplicate pushes, no location in text

## 29F UI

- [x] Mobile Radar screen: toggle, map, Start Searching, swipe cards, all states
      (unit and type checks only; not yet seen on a device)
- [x] Incoming Likes in Matches; existing Matches and Chat (a match opens the chat)
- [x] Web: Radar while the tab is open; admin campus areas
- [x] en + hi strings (Hindi marked for native review); consent text `2026-12-radar-draft-2`
- [x] `radar.like` push opens Incoming Likes (mobile); legal draft updated
- [x] Old Phase 18 web e2e (`apps/web/e2e/radar.spec.js`) rewritten for Radar 2.0 (29G)

## 29G Hardening

- [x] End-to-end A/B scenario test (on → closed → search → like → like back → match → chat)
- [x] Invariants, load (60 s positions), lint, typecheck, format, contracts, boundaries,
      location check, mobile export, migrations
- [x] Runbook, device-testing and EAS notes, legal draft, completion report, PR

## Manual steps for the owner

- Test on real Android and iOS phones with an EAS development build (29B checkpoint).
- Google Play background-location declaration (with a video); App Store review notes.
- Lawyer review of the new consent text and notice draft before `radar.v1` is turned on.
- Name campus areas in the admin console.
