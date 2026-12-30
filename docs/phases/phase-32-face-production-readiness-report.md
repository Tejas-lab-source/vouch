## Phase 32 — Face sign-up production readiness (no phone): Completion Report

**Summary:** the no-phone face route (email code → details and consents → reference photo → live
face check) is ready to switch on, but **is not on**. The web app can now use the camera and the AWS
face check under a strict Content-Security-Policy. A service-wide daily cap limits AWS spend. Public
wording is true with the flag off and on. A face privacy notice and a gate keep the route closed until
that notice is live. Every failure has a clear message. A server restart or sleep cannot activate or
strand anyone. Render syncs never reset the face settings, and the deploy workflow skips cleanly.

- **Still off:** `auth.face_signup.v1` stays **off**. Nothing was merged or deployed, and no
  production setting was changed. Phase 29 stays open.
- **Not tested for real:** no real AWS session, no real phones or laptops (see "Not tested").
- **Legal:** the face notice (`2026-12-draft-5`) and the Hindi text are drafts. They are **not yet
  reviewed by a lawyer** or a native speaker; this is said in the docs only, not in the app.

Branch `claude/phase-32-face-production-179860474530448`, from `main` `30e5610`. Approval: "Approved: Phase 32: make face
sign-up production ready for everyone…", under the non-stop rule. Decisions: `docs/PROGRESS.md`
("Phase 32 run"). ADR 0145. No open PR existed to reuse.

### What was built

| Owner item          | Where                                                                                                                                                                                                                                                                                                                       |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Camera + CSP      | `scripts/pages-headers.js` (web only): `camera=(self)`, microphone blocked; connect-src adds exactly `https://cdn.liveness.rekognition.amazonaws.com` and `wss://streaming-rekognition.ap-south-1.amazonaws.com`; script-src adds `'wasm-unsafe-eval'`. No wildcard, no `'unsafe-eval'`. Admin and landing unchanged.       |
| 1 Cloudflare Pages  | Pages builds from `main` with this script (the live headers match its output byte for byte), so no Pages setting changes                                                                                                                                                                                                    |
| 2 `FACE_DAILY_CAP`  | default 200 (recommended 100 in Render); Redis per UTC day, seeded from Postgres, taken before AWS, fail closed; shared by sign-up, the phone link and moderator requests; `FACE_CHECKS_PAUSED` (503, "try again tomorrow"); Grafana alerts "Face checks paused" and "Held account waiting…"                                |
| 2 Abuse limits      | rechecked: Turnstile, email/IP/device code limits, 3 face sign-ups per device and 20 per IP a day, 3 attempts and 10 sessions per person a day, plus the cap                                                                                                                                                                |
| 3 Wording           | claims rows 1–10 and 14 applied (English; Hindi drafts): the tagline, audience line, web meta and landing page list all three checks and never say a face check proves student status                                                                                                                                       |
| 3 Notice + consent  | notice `2026-12-draft-5` (face data, purpose, AWS as processor, automated decision, manual review, retention, withdrawal, deletion); availability block `privacy_notice` until `PRIVACY_NOTICE_VERSION` names it; sign-up already requires the current notice and the separate face consent before any photo or camera step |
| 3 Existing students | the discovery rule hides face-verified members from a student until they have seen the one-time notice (Phase 30; tests still pass)                                                                                                                                                                                         |
| 4 Messages          | camera denied, no camera, busy, poor light, phone sideways, slow network, AWS down, session expired, personal limit, daily cap; unsupported browsers told before a session is spent; sign-up resumes at the right step after signing in                                                                                     |
| 4 Restart / sleep   | a check open for 30 minutes is closed as `abandoned` (migration `20270102100000`): not an attempt, nobody activated, its frame deleted; the frame key is reserved before the write                                                                                                                                          |
| 4 Moderators        | every held account is in Admin → Verification reviews; alert after 30 minutes waiting                                                                                                                                                                                                                                       |
| 5 Render            | `render.free.yaml`: face settings are `sync: false`; production treats a missing `FACE_PROVIDER`/`SMS_PROVIDER` as `off`, so the API starts; web and admin send `1.1.0`, which `APP_MIN_SUPPORTED_VERSION=1.1.0` accepts                                                                                                    |
| 6 Docs + workflow   | launch checklist 5a and `docs/runbooks/face-signup.md` rewritten for the no-phone route; staging and production check their setup and skip cleanly; production runs only after staging deployed                                                                                                                             |
| 7 Attacker review   | see below; one real bug found and fixed (one link could open three AWS sessions at once)                                                                                                                                                                                                                                    |

### Attacker review

| Attack                       | Result                                                                                                                                                   |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Skip steps through the API   | no face check without the notice, consents and reference photo (`VERIFICATION_STEP_MISSING`); nobody activated                                           |
| Another person's check       | `404`; neither account changes                                                                                                                           |
| Another person's link        | a link finishes only the check it started (`SECURITY_LINK_INVALID`)                                                                                      |
| Replay                       | a check's result is read once; replaying "pass" on a failed check stays failed; a used link is refused                                                   |
| Racing one link              | **was a bug:** 3 parallel starts opened 3 AWS sessions. Fixed with a one-time claim per link (fail closed); the test fails without the fix               |
| Two accounts at once         | per-device, per-IP and per-person limits, plus face dedupe (a second account with the same face goes to a moderator)                                     |
| Code guessing                | email codes: attempt limit then a new code needed (existing tests); link tokens are 256-bit, a guess is refused                                          |
| Someone else's photo         | the live face must match the reference photo (95%), so a printed or uploaded photo fails liveness or the match                                           |
| Secrets or face data in logs | logger redacts email, tokens, device ids, frames and scores; a test scans every log line of a full link check for the email, tokens, link and frame keys |

Not closed by code: the device id is chosen by the client, so the IP limit, captcha and daily cap
are the backstop against many accounts from one device.

### Tests added (none skipped, none weakened)

- `phase32/face-attacker.integration.test.js` (6): the attacks above, on real Postgres, Redis and S3.
- `phase32/face-cap.integration.test.js` (3): cap counted before AWS, all entry points, fail closed.
- `phase32/face-restart.integration.test.js` (3): abandoned checks closed, recent ones kept, reserved
  key reused.
- `platform/pages-headers.test.js` (8): camera and face hosts on web only, region checked.
- `platform/face-signup.test.js` (+2): the `privacy_notice` block.
- `platform/deploy-workflow.test.js` (2): every step gated; production needs staging.
- `launch/paid-services-off.test.js` (+3): production defaults, `sync: false`, web/admin version.
- `i18n`: draft-5 notice (3), claims (3). `features-core`: failure keys and browser support (4).
  `web`: unsupported browser (1).
- One test changed meaning on purpose: `SERVER_ERROR` used to show no message and now shows "the
  face check service is down" (owner item 4).

### Checks (Node 24.24.0)

typecheck, lint, format, boundaries, contracts check and diff, secrets scan: all pass. Web bundle
197.5 KB of 200 KB. `pnpm audit --prod` clean after raising the `minimatch` override (a new
advisory, GHSA-p9q2-3w37-w9wr, found by CI).

| Suite                                          | Passed                                                        |
| ---------------------------------------------- | ------------------------------------------------------------- |
| API (real Postgres, Redis, S3)                 | 1,729 (13 skipped: real-provider and timing tests, as before) |
| contracts                                      | 2,090                                                         |
| features-core / domain / api-client / realtime | 166 / 37 / 13 / 14                                            |
| web / admin / mobile                           | 87 / 28 / 70                                                  |
| i18n / ui-web / ui-tokens / ui-native          | 35 / 25 / 8 / 3                                               |
| web end-to-end (CI, Playwright)                | 32 (1 skipped, as before)                                     |

CI on `0331359`: all 10 jobs green. The e2e stack now runs under the face notice
(`PRIVACY_NOTICE_VERSION=2026-12-draft-5`), because the new gate correctly hid face sign-up under
draft-4.

### Browser proof (CSP)

The production web build was served with the exact `_headers` in Chromium (fake camera) at
`/verify/face`. Result: camera allowed; the BlazeFace model and both TFJS WASM files loaded from the
real AWS CDN and compiled; **zero CSP violations**; no console errors. The AWS WebSocket was mocked
(no AWS account here). With the old Permissions-Policy the camera was refused, as expected.

### Not tested with real AWS or devices

- a real Rekognition liveness session, match, age estimate and collection (all simulated);
- real phones and laptops: Chrome, Safari and Firefox on Android, iPhone and desktop (support is
  checked in code: secure context, camera API, WebAssembly, WebSocket; Amplify supports current
  Chrome, Safari and Firefox; the checklist 5a has the device matrix);
- the live Cloudflare Pages build after merge, and a real Render Blueprint sync;
- Grafana alerts firing in the real stack.

### Notes

- `render.yaml` (paid plans, not used) still has fixed face values; only `render.free.yaml` changed.
- A browser holding an old cached web bundle may see "update the app" once; reloading fixes it.
- On the free plan the alert gauges update only while the server is awake.

### Fix round (owner, 2026-12-30)

| Owner item            | Result                                                                                                                                                                                                                                                                                                                            |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Placeholders filled | `packages/i18n/src/operator.js` is the one place: operator Tejas Sangvi (individual, no registered company yet), Noida, Uttar Pradesh, India; grievance officer Tejas Sangvi; the confirmed email; 180 days legal retention. Notice draft-5 (still "draft"), grievance page, web/mobile, landing use it. Older notices unchanged. |
| 2 Placeholder test    | `apps/api/test/platform/public-placeholders.test.js`: notice in use, face notices, en/hi strings, web/admin/landing pages; face sign-up blocked (`privacy_notice`) while its notice has one                                                                                                                                       |
| 3 Age wording         | "an estimate only, not proof of age"; never "checked that you are an adult" (tests)                                                                                                                                                                                                                                               |
| 4 No rules            | "small group first" removed from runbook and checklist; enable with no rules; Admin warns when the flag has rules                                                                                                                                                                                                                 |
| 5 Cap                 | runbook and checklist recommend `FACE_DAILY_CAP=100`                                                                                                                                                                                                                                                                              |
| 6 Lawyer review       | checklist row: required before public marketing or opening to more colleges                                                                                                                                                                                                                                                       |
| 7 Walkthrough         | phone and laptop, plus a held sign-up; 40 screenshots in `docs/phases/phase-32-walkthrough/`; 8 fixes (see PROGRESS "Fix round")                                                                                                                                                                                                  |

**Consequence of item 1:** draft-5 is now the default notice, so after merge every member accepts
it at their next sign-in (unless Render pins `PRIVACY_NOTICE_VERSION`). **Owner action:** Render's
`SUPPORT_EMAIL` today is a different address from the one in `operator.js`; set it to match.
