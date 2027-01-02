## Phase 34 — Free now + Meet here: Completion Report

**Summary:** two simple features were added beside Radar. Radar itself is unchanged.

- **Free now** is a tab inside Discover. You say "I'm free for 1 hour" for chai, food, a walk or
  study. You see who else is free and can wave. A wave back opens a normal match with
  "You both waved".
- **Meet here** is a small plan inside a matched chat. You pick one of the campus's places and a
  time. The other person answers, and each of you can mark "On the way" or "Here".

Neither feature uses GPS, location or distance, and neither ever says someone is on campus. The
server enforces every rule. Both flags, `free_now.v1` and `meet_here.v1`, are **off by default**.
Nothing was merged, deployed or turned on, and no real JIIT places or map were added.

- Branch: `claude/free-now-179886597613241`, from `main` `5284e82`.
- Approval: "Approved: start Phase 34", under the non-stop rule.
- Decisions D1–D14: `docs/PROGRESS.md` ("Phase 34").
- ADR: `docs/adr/0147-free-now-and-meet-here.md`.

### 1. What was built

| Owner item                     | Where / how                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Flags                          | `free_now.v1`, `meet_here.v1` in the flag registry and `GET /v1/config`; both default off; every new route answers `FEATURE_DISABLED` when off                                                                                                                                                                                                                                             |
| Free now start screen          | Chai / Food / Walk / Study; Everyone / Women only / Matches; "I'm free for 1 hour" (`PUT /v1/free-now/session`); one 1-hour session per person; "I'm done" (`DELETE`)                                                                                                                                                                                                                      |
| List + quiet screen            | `GET /v1/free-now`: you must be free to see anyone. The Discover eligibility check runs both ways (gender/interest, blocks, bans, account/profile state, privacy, college rules), then the audience rules. Fewer than 3 eligible people → `state: "quiet"` with no names, ids or count, in the API too                                                                                     |
| Waves                          | `POST /v1/free-now/waves` always answers `{ ok: true }`. It counts only for someone in your latest list, once per person per hour, 20 an hour. Waves are their own table, never likes. Wave back (`/waves/{id}/back`) makes a normal match under the existing pair lock, so two waves at once make one match. "Not now" (`/dismiss`) is never shown to the sender                          |
| Push                           | "Someone waved at you on Vouch" (template `freenow.wave`, no activity or place), under the matches preference                                                                                                                                                                                                                                                                              |
| Removal at once                | Block (either way), ban, account deletion, "I'm done" and an open Radar restriction remove the person from lists and waves on the next read; the block, ban and deletion consumers also delete their rows                                                                                                                                                                                  |
| No campus                      | `CAMPUS_REQUIRED`; the app shows the existing campus picker                                                                                                                                                                                                                                                                                                                                |
| Chat opener                    | "You both waved" + 3 starter lines (`GET /v1/free-now/intro/{id}`), shown in the chat's starters slot                                                                                                                                                                                                                                                                                      |
| Meet here                      | Only in a matched, open chat where both people share a campus with ≥ 2 active places. The picker has a map (web) or list, and Now / 10 / 20 min: "Ask Riya". The card offers "OK, see you there" / "Other place" / "Not today". Statuses are Not left yet / On the way / Here, and each person sets only their own. When both are Here, both see "You're both here"                        |
| Plan lifetime                  | One open plan per chat; it closes on cancel, 2 h after its time (checked on read) or when the chat closes (block or unmatch)                                                                                                                                                                                                                                                               |
| Places admin                   | Admin "Meet places" panel: add, edit, reorder, turn off. Admin role only (moderators refused); audited as `meet.place_created` / `meet.place_updated`                                                                                                                                                                                                                                      |
| Campus map                     | Optional SVG per campus at `apps/web/public/campus-maps/{campusId}.svg`, listed in `apps/api/src/modules/chat/domain/meet-maps.js`. Only a made-up demo map is listed                                                                                                                                                                                                                      |
| Clean-up (no every-minute job) | Expiry is checked on every read. The existing nightly `matching.retentionTick` deletes ended sessions and expired waves (after 1 h), and `chat.retentionTick` deletes meet statuses                                                                                                                                                                                                        |
| Clients                        | `features-core/free-now` hooks: no polling. Data is read on open, on focus, with Refresh / pull-to-refresh, and on socket `free_now.changed` / `meet.update`. `@vouch/i18n/free-now` has en + hi. Web and mobile screens use Burgundy & Paper tokens in light and dark, with buttons ≥ 44 px and labelled controls. Every state is covered: loading, empty, quiet, expired, offline, error |
| Docs                           | ADR 0147; `docs/data-model.md`; `docs/legal/privacy-notice-free-now-draft.md` (draft, lawyer review); `docs/guide/features/40-free-now-and-meet-here.md`; PROGRESS                                                                                                                                                                                                                         |

Endpoints:

- `GET /v1/free-now`
- `PUT|DELETE /v1/free-now/session`
- `POST /v1/free-now/waves`
- `POST /v1/free-now/waves/{id}/back|dismiss`
- `GET /v1/free-now/intro/{id}`
- `GET|POST /v1/conversations/{id}/meet`
- `POST /v1/conversations/{id}/meet/{planId}/answer|status|cancel`
- `GET|POST /v1/admin/meet-places`
- `PUT /v1/admin/meet-places/{id}`

### 2. Test results (Node 24, real Postgres and Redis in containers)

| Check                                                                                         | Result                                                                       |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| contracts generate / check, format, typecheck, lint, boundaries, secrets                      | all pass                                                                     |
| API (vitest, integration included)                                                            | 1813 passed, 13 skipped (existing opt-in files); 218 files passed, 2 skipped |
| Phase 34 integration tests                                                                    | 24 / 24 (16 Free now + 8 Meet here)                                          |
| contracts                                                                                     | 2213 / 2213                                                                  |
| features-core                                                                                 | 195 / 195 (5 new in `free-now.test.js`)                                      |
| web unit                                                                                      | 92 / 92                                                                      |
| mobile                                                                                        | 70 / 70                                                                      |
| admin                                                                                         | 30 / 30                                                                      |
| i18n 38, domain 37, ui-web 25, realtime 14, api-client 13, ui-tokens 8, config 4, ui-native 3 | all pass                                                                     |
| Web browser e2e (Playwright, full suite)                                                      | 41 passed, 1 skipped (the existing opt-in `perf.spec.js`, `E2E_PERF=1`)      |
| Web initial JS                                                                                | 199.2 KB of the 200 KB budget                                                |

The owner's test list, and where each item is tested (`test/modules/phase34/`):

- Flags off refuses.
- Not-free sees no one.
- Fewer than 3: no names, ids or count.
- Women only, Matches, preferences, blocks and bans all work both ways.
- Waving at someone not shown: the same answer, and nothing happens.
- "Not now" is never visible to the sender.
- Two waves at once make one match.
- Expiry works with no job.
- Plans are members-only; each person can change only their own status.
- No location column in the new tables.
- No location field in any request or response.

The browser test (`apps/web/e2e/free-now.spec.js`) also checks that no "km" or "nearby" wording
appears.

Problems the full run found and fixed (none skipped or weakened):

- The nightly tick's return value was restored.
- The migrations test now lists the 3 new migrations and 5 new tables.
- The consistency job now knows the new user-id columns and has read grants on them (ids only).
- The Phase 14 every-route test raises the per-IP limit for itself only. It now sends more than
  1,000 rejected requests in one minute, from one IP.
- The browser run found three bugs in the new screens, all fixed:
  - a refetch closed the open wave dialog;
  - the lazy-page wrapper re-mounted a loaded screen and lost its state;
  - the web chat did not pass the conversation id to the starters slot.

### 3. Screenshots (web, light and dark)

All in `docs/phases/assets/phase34/`, each as `-light.png` and `-dark.png`:

| Screen                            | File                |
| --------------------------------- | ------------------- |
| Free now start                    | `free-now-start`    |
| Quiet (fewer than 3)              | `free-now-quiet`    |
| List with waves                   | `free-now-list`     |
| Incoming wave                     | `free-now-incoming` |
| Chat: "You both waved" + starters | `free-now-chat`     |
| Meet here picker (map + list)     | `meet-picker`       |
| Ask card (other person)           | `meet-ask`          |
| Plan with statuses                | `meet-plan`         |
| "You're both here"                | `meet-both-here`    |
| Admin Meet places panel           | `admin-meet-places` |

The admin app has no dark theme, so both admin shots look the same. The places in the shots are
made up ("Demo Canteen" and others).

### 4. Migrations, settings, permissions

- Migrations (additive; no location columns):
  - `20270104100000_matching_free_now`: `matching.free_sessions`, `matching.free_waves`.
  - `20270104100100_chat_meet_here`: `chat.meet_places`, `chat.meet_plans`,
    `chat.meet_statuses`; new chat message kind `meet`.
  - `20270104100200_platform_free_now_grants`: column-level SELECT on the new user-id columns for
    the consistency job.
- Settings: no new environment variables. Two feature flags, both off.
- Permissions:
  - Meet places: admin role only, audited.
  - Users: all checks are on the server.
  - No new database role. The matching and chat roles own their tables.

### 5. Choices made (simplest and safest where the plan was open)

- D1 Free now is in the matching module, so a wave back uses the same match lock.
- D2 Meet here is in the chat module, like chat games.
- D3 "Same campus" means the account's campus.
- D4 The Discover eligibility check is reused unchanged.
- D5 The quiet rule is "fewer than 3 others".
- D6 "Women only" means that person sees only women, and only women can see or wave at them.
  "Matches" means active matches only.
- D7 A wave always gets the same answer.
- D8 "Not now" is stored only for the receiver's current hour.
- D9 Expiry is checked on read, and the nightly purge does the deleting.
- D10 The optional map is an SVG in the repo.
- D11 Wave pushes follow the matches preference. The likes digest is off by default, so using it
  would silence waves.
- D12 Radar is untouched.
- D13 Feature restrictions: an open **Radar** restriction also keeps a person out of Free now
  (`FEATURE_RESTRICTED`; never listed; waves hidden). This avoids a new restriction type and a
  migration.
- D14 The Discover tab uses a new `discover.tabs` slot, and the page passes in the campus picker.
  This keeps the import boundaries.
- Local-only `apps/api/scripts/meet-dev-seed.js` adds a made-up demo campus with four made-up
  places, for trying it locally. It is never run in production.

### 6. Not done / not tested

- Mobile shows places as a list; it has no map image. The mobile screens were not run on a real
  phone. Only the unit tests and the bundle ran.
- The admin app is light-only.
- Hindi strings need a native speaker's review.
- No real push delivery was tested (the push is checked at the template and queue level).
- There is little room left in the web bundle: 0.8 KB under budget.
- The "You both waved" starters can repeat Phase 33's general starters in the same chat.
- The privacy notice text is a draft for lawyer review. `PRIVACY_NOTICE_VERSION` was not changed.
- No load test for Free now. It adds one read per open or refresh and no background work.
- The assigned branch `claude/lucid-rubin-foq2uj` was not used. It still holds the merged Phase 29
  commits, and a force-push is not allowed.

### 7. Deploy and turn-on steps (for the owner)

1. Merge the PR after review. The normal deploy runs the three migrations (additive, safe while
   the flags are off).
2. Add real places for a campus: Admin → **Meet places** → enter the campus id → add at least 2
   places (name, optional note and spot, icon, map pin as a percent of the map image). Use only places the college has
   approved.
3. Optional map: add `apps/web/public/campus-maps/{campusId}.svg` and one line in
   `apps/api/src/modules/chat/domain/meet-maps.js`, then deploy.
4. Publish the privacy notice update after lawyer review (draft:
   `docs/legal/privacy-notice-free-now-draft.md`).
5. Turn on in Admin → **Feature flags**: `free_now.v1`, and later `meet_here.v1`. Turning either
   off hides it again at once. No data is lost, and the nightly job still cleans up.
