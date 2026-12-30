# Guide progress checklist

This file tracks the work on the beginner guide in `docs/guide/`. If the work stops part-way,
read this file and `git log`, then carry on from **Next step**.

Branch: `claude/beginner-guide-1798635500` (one PR, never merged by the writer).

## Next step

Step 8: coverage table, re-trace, scripted checks, beginner read-through, PR and CI.

## Checklist

### Step 1 · Feature list

- [x] `00-feature-list.md` (39 features; 321 endpoints, 62 events, 31 schedules, 23 flags, 42 panels, 22 socket messages)

### Step 2–4 · Big picture, technologies, database

- [x] `01-system-overview.md`
- [x] `02-tech-and-services.md`
- [x] `03-database.md`

### Step 5 · One file per feature (`features/`)

- [x] 01 sign-up-college-email (quality example)
- [x] 02 sign-up-face-check
- [x] 03 id-card-verification
- [x] 04 sign-in-and-sessions
- [x] 05 student-status-and-graduation
- [x] 06 consents-and-privacy-notice
- [x] 07 campus
- [x] 08 onboarding
- [x] 09 profiles
- [x] 10 photos-and-moderation
- [x] 11 profile-privacy
- [x] 12 discovery-and-recommendations
- [x] 13 discovery-settings-and-clusters
- [x] 14 swipes-and-likes
- [x] 15 matches
- [x] 16 chat
- [x] 17 chat-games
- [x] 18 club-feed
- [x] 19 clubs
- [x] 20 college-hub
- [x] 21 events
- [x] 22 gossip
- [x] 23 radar
- [x] 24 search
- [x] 25 notifications
- [x] 26 blocks
- [x] 27 reports-and-warnings
- [x] 28 bans-restrictions-appeals
- [x] 29 account-deletion-and-export
- [x] 30 grievances-and-lawful-requests
- [x] 31 safety-help-and-notices
- [x] 32 appearance-and-language
- [x] 33 landing-page
- [x] 34 admin-console
- [x] 35 admin-verification-queues
- [x] 36 app-config
- [x] 37 background-jobs
- [x] 38 operator-scripts
- [x] 39 health-and-monitoring

### Step 6–7 · Journey and extras

- [x] `04-full-journey.md`
- [x] `05-security-and-privacy.md`
- [x] `06-run-and-debug.md`
- [x] `07-glossary.md`
- [x] `08-known-issues.md`
- [x] `README.md`

### Step 8 · Checks

- [ ] Coverage table (features, routes, events, tables, flags)
- [ ] Re-trace every feature
- [ ] Script: paths, function names, links, Mermaid rendering
- [ ] Beginner read-through
- [ ] `pnpm format:check` passes
- [ ] PR open, CI green

## Notes kept for later files

These are things found while reading the code. They go into `08-known-issues.md`.

- `adminUnblock` (`POST /v1/admin/users/{userId}/unblock`) exists in the API and in
  `packages/api-client`, but no screen in `apps/admin/src` calls it.
- Several events have no subscriber: `chat.game_started.v1`, `chat.game_ended.v1`,
  `club.grant_ended.v1`, `event.*`, `host.approved.v1`, `gossip.post_*` (except
  `threat_blocked`), `search.discoverability_changed.v1`, `appeal.decided.v1`.
- `render.free.yaml` sets `RECS_TRACKING_ENABLED='false'`, while the code default is `true`.
- `createIdCardUploads` (`POST /v1/verification/id-card/uploads`, ID + selfie) has no web or mobile caller; only the API keeps it.
- `FACE_DAILY_CAP`: code default 200; `docs/PROGRESS.md` recommends 100 for Render, while the `render.free.yaml` comment says "first: 200".
- Campus change requests: `GET /v1/admin/campus-requests` and its decision route exist, but `apps/admin` has no screen for them (API only).
- On Supabase Storage there is no lifecycle rule for `uploads/raw/`, and the main bucket is public (`docs/infrastructure.md`).
- An external service not in the old docs: OpenAI (`TEXT_MODERATION_PROVIDER=openai`) for
  Gossip text checks.

- Radar 2.0 UI (P29F) is still pending in `docs/PROGRESS.md`; the backend is built.
- No module subscribes to any `event.*` event (feature 21).
- Radar needs `RADAR_ZONE_SECRET` and `RADAR_ANGLE_SECRET` set before it can turn on (`ready()`).
- Language: only the victim help page offers Hindi; `loadHindi` has no caller in the apps.

- Fixed during Step 7: feature list row 7 (Campus) said "Working"; the code gates it behind
  `college_hub.v1` (default false), so it is now "Built but switched off".
- Fixed during Step 7: `identity.sessions` was written in features 28 and 29; the real table is
  `identity.auth_sessions`.

## Blocked or failed items

None yet.
