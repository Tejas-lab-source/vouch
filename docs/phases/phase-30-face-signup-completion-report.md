## Phase 30 — Phone + face sign-up: Completion Report

### ⚠ Found in older code (read first)

1. **`apps/api/test/db/migrations.test.js` failed on `main` (Phase 29).** Its expected lists were
   missing the two Radar 2.0 migrations and the table `radar.campus_areas`, so the test failed for
   everyone on `main`. Fixed in Stage 1 by adding them (`f7253fe`). No code behaviour changed.
2. **`pnpm audit --prod` failed on `main`** (domutils, node-forge advisories). Fixed by version
   overrides as its own commit (`f7ce9ef`); the audit is not disabled.
3. **The admin app reported version 1.0.0.** The API's version gate applies to staff requests too,
   so setting `APP_MIN_SUPPORTED_VERSION=1.1.0` (needed for face sign-up) would have locked staff
   out of the admin console. Raised to 1.1.0 in Stage 8 (`61a3908`).

**Summary:** students without a college email can join with their phone and their face: SMS code
→ any email → details (with a separate biometric consent) → sealed reference photo → live check.
Clear passes become active and go to onboarding; anything unclear waits for a moderator, and the
member is never told why. Face accounts show **"Face verified"**, never a college, and cannot use
Clubs/Feed, College Hub, Events, Gossip, Radar or People Search until a student ID is approved.
Students get "Only show verified students" (both ways, off by default) and a one-time notice
before they first see a face account. The college-email route is unchanged. Everything is behind
`auth.face_signup.v1`, which is **off** (env default false; production refuses to start with it on
while SMS or FACE is off). **Nothing was tested with real SMS, real AWS or real phones.**

Branch `claude/phase-30-face-signup-1798482894`. Approval "Approved: start Phase 30", decisions
1–10 as recommended, corrections A1–A5, the non-stop rule (`docs/PROGRESS.md`, "Phase 30 run").
ADRs 0138–0143.

### Owner review fixes (2026-12-29, before approval)

The owner did not approve Phase 30 and asked for five fixes on the same branch and PR. The flag
stays off; nothing was merged or deployed.

| Fix                   | Commit          | What changed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Face template retry | `48b4b74`       | An automatic approval no longer activates the account before its face template exists. The face check row records `template_status` (pending → saved/failed), attempts, next try and a short error. The template is saved right after approval and, if that fails, by the minute job `safety.faceTemplateTick` (6 tries, 1/2/4/8/16 min backoff). The member sees the neutral "checking" state meanwhile. Activation (`verification.face_passed.v1`) is written in the same transaction as the template, so the main photo is re-checked against the saved template then. |
|                       |                 | **Idempotent:** one global try-lock serialises template saves; a face already indexed for this account before a crash is adopted (never indexed twice); extra faces for the same account are deleted; the sealed frame is kept until the template is saved (retention skips pending/failed rows). **Same face, same moment:** under the lock the second account sees the first one's template and goes to a person (`duplicate`), so both cannot auto-activate.                                                                                                           |
|                       |                 | **After 6 failures:** gauge `vouch_face_templates_failed`, Grafana alerts (failed > 0 for 5 min, critical; pending > 20 for 30 min, warning), admin panel "Face templates not saved" with an audited **Retry** (`GET /v1/admin/face-templates/failed`, `POST /v1/admin/face-templates/{id}/retry`, moderator). Runbook `docs/runbooks/face-signup.md`.                                                                                                                                                                                                                    |
| 2 SMS cap alert       | `48b4b74`       | New `identity/application/sms-budget.js`, used by both `phone.js` and `signup-phone.js`: `vouch_sms_cap_reached` is 1 when the daily cap refuses a send and 0 after a successful send, on both routes.                                                                                                                                                                                                                                                                                                                                                                    |
| 3 Age rule            | `48b4b74`       | New `FACE_SIGNUP_MIN_AGE_LOW` (13–30, default 18). Face sign-up only: an estimate whose low end is under it goes to manual review (`under_age`), as does no estimate (`age_unavailable` on the second try). Never refused automatically; the estimate is never shown. Photo moderation is unchanged.                                                                                                                                                                                                                                                                      |
| 4 Claim wording       | `78cdf3b`       | `docs/legal/verified-students-claims.md`: a wording rule (say what was checked; a face check shows a real, live person with one account, never student status) and rewritten English and Hindi replacements, e.g. "Every account is checked: college email, student ID or a live face check." New row for the notice draft's "only for students aged 18 or over". Notice draft aligned. Not published.                                                                                                                                                                    |
| 5 Checks, CI          | `940c67c`, this | Full run below. Three test problems found and fixed at the cause (no test skipped or weakened): see "Fixes found by the final runs".                                                                                                                                                                                                                                                                                                                                                                                                                                      |

**New tests (`test/modules/phase30/face-template.integration.test.js`, 10; `sms-cap.integration.test.js`, 2):**

- indexFace fails once, then the job saves the template; the account is "checking" until then and
  activates once; the main photo is re-checked.
- indexFace keeps failing: 6 attempts, status `failed`, frame kept, gauge 1, listed for staff;
  staff Retry saves it (audit row), a second Retry is harmless.
- The process stops after IndexFaces but before saving: the next run adopts that face; IndexFaces
  ran once; one template.
- Event replay: the activation event delivered twice and an extra job run change nothing.
- Two accounts with the same face finishing at the same moment: exactly one active, the other in
  manual review (`duplicate`); one template.
- Age 14–17, 14–20, 17–25 → manual review, status JSON has no age; 18–26 → automatic; no estimate
  → retry, then `age_unavailable` review.
- SMS cap: both routes set `vouch_sms_cap_reached` to 1 at the cap and 0 after a send; the cap is
  shared between them.

**Fixes found by the final runs (cause fixed, assertion unchanged):**

1. `test/db/profile-v2.test.js` migrates down a fixed number of steps to undo the Phase 16
   columns; the new face-template migration used up the last step of its 70. Now 90.
2. `face-template` tests: the 10 s default was too short under a full-suite load (they wait for
   the outbox and may wait up to 5 s for the template lock held by the live minute job). 60 s.
3. Web `App.test.jsx` "victim help is public" failed once in GitHub CI: the page is a lazy route
   and its chunk took over the 1 s default on a cold runner. It now waits 5 s like the other
   lazy-route tests in that file.
4. `phase30/discovery` failed in GitHub CI on the approval commit `fd63725`: its face account had
   no face template, so whenever the photo job ran after the test marked it face-verified, the
   rule "a face account's main photo must be its verified face" correctly hid it. The setup now
   builds a real face account (main photo indexed as its template, photo checked as `match`)
   and waits until every viewer is readable. Product code unchanged.
5. `face-template` "process stops between indexing and saving" timed out once under parallel
   load (not reproduced in 12 later runs). The test now runs the tick until the template row
   is `saved`, checks the activation event, then waits for the account, so a slow step is named.
   The assertions are the same or stronger.

### Commits

| Stage                | Commit    | Summary                                                                                    |
| -------------------- | --------- | ------------------------------------------------------------------------------------------ |
| 0 Audit              | `f7ce9ef` | `pnpm audit --prod` clean (overrides)                                                      |
| 0 Progress           | `30338f2` | Approval, corrections and the non-stop rule recorded                                       |
| 1 Foundations        | `f7253fe` | Additive contracts, env, the combined check (A1), migrations, migrations-test fix          |
| 2 Phone first        | `2cdc84b` | SMS code → hashed ticket bound to the device; `verifyOtp` with `face`                      |
| 3 Face flow          | `61d59dd` | Auto activation, manual review (D3, A5), age estimate, lifecycle, cover-face rule          |
| 4 Student rule       | `a686201` | One server rule, locks, `sv` hint only (A2), ID upgrade with confirmed college (A3), cards |
| 5 Admin              | `c52f7bb` | "Held because", claimed college, confirm-college form, sign-up status with blocks          |
| 6 Clients            | `9f07ad7` | Web + mobile flows (en + hi), locks, notice, setting, camera help, lazy chunks             |
| 7 Privacy            | `b7db0b9` | Notice draft-5, claims inventory (A4), logger redaction                                    |
| 8 Verification, docs | `61a3908` | Browser test, activation fix, admin 1.1.0, ADRs, CHANGELOG, READMEs, launch checklist      |
| 8 Report             | this      | This report, PROGRESS                                                                      |

### Test counts (all run on Node 24 in this container, after the owner fixes)

| Suite                                      | Result                                                                                                         |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| API (full, Testcontainers)                 | **1679 passed, 13 skipped, 0 failed** (203 files passed, 2 skipped)                                            |
| — of which Phase 30 API tests              | signup 16, face 15, face-template 10, sms-cap 2, student-lock 8, discovery 5, platform face-signup 6, logger 3 |
| Contracts                                  | 2090 passed                                                                                                    |
| features-core                              | 158 passed                                                                                                     |
| i18n                                       | 29 passed                                                                                                      |
| domain                                     | 37 passed                                                                                                      |
| api-client / realtime / ui-web / ui-native | 13 / 14 / 25 / 3 passed                                                                                        |
| Web (unit)                                 | 79 passed                                                                                                      |
| Mobile (unit, static render)               | 68 passed                                                                                                      |
| Admin                                      | 24 passed                                                                                                      |
| Web browser tests (Playwright, real API)   | **32 passed, 1 skipped** (33)                                                                                  |
| Typecheck / lint                           | 0 errors / 15 of 15 tasks                                                                                      |
| Boundaries                                 | no violations (1377 modules, 4365 dependencies)                                                                |
| Contracts diff vs `origin/main`            | no breaking changes                                                                                            |
| `pnpm audit --prod`                        | no known vulnerabilities                                                                                       |
| Secrets scan                               | no findings                                                                                                    |
| Web initial JS                             | 197.1 KB of the 200 KB budget                                                                                  |

The first full API run of this round failed only because the container's Docker daemon had
stopped overnight (859 tests could not start Postgres); after restarting Docker the run above is
green. Earlier counts (before the fixes): API 1667 passed, contracts 2080, features-core 157.

The 13 skipped API tests are the existing opt-in ones: real AWS face and real MSG91 provider
tests (need real keys; not available here), the Python trainer, and two measurement tests. The
skipped browser test is the opt-in performance test (`E2E_PERF=1`). No test was skipped, removed
or weakened in this phase.

**One flaky test fixed at its cause:** in the first full run, `phase30/signup` "reveals
PHONE_IN_USE and ACCOUNT_BANNED only after a correct code" failed once: it asked about a banned
phone before the outbox consumer had recorded the ban. It now waits for the banned-phone row; the
assertion is unchanged. The second full run above is green.

### Evidence for the owner corrections

**A1 — the flag is safe.**

- One function, `apps/api/src/platform/face-signup.js`: stored flag (overrides env) AND SMS on AND
  FACE on AND min app version ≥ 1.1.0. Used by the sign-up routes, `GET /v1/config` and
  `GET /v1/admin/face-signup`.
- Tests `test/platform/face-signup.test.js`: "is available only when the flag, SMS, face and the
  minimum app version all allow it"; "refuses when a stored flag is on but a provider is off";
  "refuses when a stored flag is on but old apps are still allowed"; "a stored flag overrides the
  env default both ways"; "lists every block at once, for the staff page"; "the env default is off
  unless FACE_SIGNUP_ENABLED is true".
- `phase30/signup.integration`: "GET /v1/config shows face sign-up and hides the old ID-first
  entry; staff see why"; "turned off: new sign-ups are refused, existing face accounts still sign
  in". Startup guard: `launch/paid-services-off.test.js`.
- Staff see why: the admin Flags panel card (`apps/admin/test/face-signup-status.test.jsx`).
- Browser: `apps/web/e2e/face-signup.spec.js` turns the **stored** flag on and back off.

**A2 — old tokens neither lock out nor let in.**

- `platform/student-status.js` looks the status up on every request; the token's `sv` is a hint.
- `phase30/student-lock.integration`: "old tokens (no sv) and forged claims: the server decides
  (A2)"; "new tokens carry the sv hint; the status endpoint tells the client what to show";
  "becoming a verified student unlocks at once, without signing in again"; "every locked endpoint
  refuses a face account before reading anything (access matrix)"; "the same endpoints never
  answer STUDENT_VERIFICATION_REQUIRED to a college student".

**A3 — the claimed college is internal; the moderator confirms it.**

- `phase30/discovery.integration`: "a claimed college never counts as "my college", on either side";
  "after the notice the face account appears, labelled "Face verified" with no college or campus".
- `phase30/face.integration`: "approving a student ID needs the confirmed college; the account
  becomes id_card and unlocks"; "a different college on the ID is corrected (audited) everywhere
  before unlocking"; "a rejected student ID leaves the account face-verified and locked".
- Admin: the "Approve student ID (confirm college)" form (`apps/admin/test`).

**A4 — the "verified students only" promise.**

- Inventory with replacements (en + hi): `docs/legal/verified-students-claims.md` — 13 claims become
  false when the flag goes on; **launch blocker**, listed in `docs/runbooks/launch-checklist.md` 5a.
- Setting off by default, both ways, and the one-time notice before any face account is seen:
  `phase30/discovery.integration` "before the notice a student sees no face account; the notice is
  due and the setting is off"; ""Only show verified students" works both ways and a built deck
  drops the face account at once". Web `test/face-signup.test.jsx` and mobile `test/phase30.test.jsx`
  render the notice with both choices and the setting.

**A5 — age and face failures never auto-activate; the reason is never shown.**

- `phase30/face.integration`: "an estimated minor is held as under_age, never activated or refused
  automatically"; "no age estimate is a provider error first (no attempt used), then a manual
  review (A5)"; "provider errors keep the 3 attempts but count towards 10 sessions a day"; "a
  possible duplicate is held for a person with a neutral status"; "a banned face is held as
  banned_face; approval still needs the written override"; "a spoof or another face fails, uses an
  attempt and never activates".
- The member sees only `accountCheck: 'checking'` ("We're checking your account"); the reason is
  in a staff-only field (`reviewReason`).

### Bug found by the new browser test (fixed)

After the live check passed, the web verify page stayed on "Verify with your student ID / You are
ID verified" and never reached onboarding: the access token still said "waiting for review"
(`pr` claim), so every call answered `ACCOUNT_PENDING_REVIEW`. Fixed in features-core for web and
mobile: poll while activating, then `enterApp()` refreshes the session and resets cached queries
before entering the app; face-specific title and text ("Check it's you", "You are face verified")
in en + hi. Unit tests added; the browser test now passes end to end.

### Not tested (blocked: real services or devices)

- **Real SMS:** MSG91 and TRAI DLT templates (the development SMS adapter was used; codes read from
  the API log).
- **Real AWS Rekognition:** Face Liveness, CompareFaces, SearchFacesByImage, IndexFaces,
  DetectFaces age range, the IAM policy (incl. the new `DetectFaces`) and the liveness client role.
  The development face provider and the adapter's unit tests were used.
- **Real Cloudflare Turnstile** on the phone step (development captcha).
- **Real devices:** the native liveness module on Android and iOS, camera permission prompts and
  the four camera-help messages on hardware, "Continue on your phone" on a second device, SMS
  autofill. Mobile screens were tested by static rendering only.
- **Hindi** strings (`hi-face.js`, Phase 30 core keys) are machine-checked for parity only; a
  native speaker must review them.
- **Legal:** the notice draft and claim replacements are not reviewed by a lawyer.
- **Load:** no k6 run for the phone step or face sessions (SMS and Rekognition cost real money).
- **Owner fixes:** the template retries, the same-face race and the age rule were tested with the
  development face provider only; real Rekognition IndexFaces/SearchFacesByImage timing and
  errors and real DetectFaces age ranges were not tested. The Grafana alerts were built and
  checked as code, not fired in a real Grafana.

### Decisions made without owner

From the stage log (details in `docs/PROGRESS.md`):

1. `FACE_SIGNUP_ENABLED` defaults to false in the schema; `.env.example` and the test env turn it on.
2. `.env.example` sets `APP_MIN_SUPPORTED_VERSION=1.1.0` so the combined check can pass locally.
3. While face sign-up is unavailable, a face email code goes only to an existing account's address
   (still answering `{ sent: true }` to everyone).
4. Sign-up SMS codes are keyed by number and device; the ticket is bound to the same device.
5. For a face sign-up the notice and age checks run before the email code is used.
6. `identity.student_status_v` is the one SQL rule for "student verified".
7. Automatic approvals are recorded on the face check row, not in the staff audit log.
8. A second age failure within 24 hours goes to a person (`age_unavailable`).
9. A face account's main photo must be its verified face (hidden otherwise; fail closed on errors).
10. Unbanned or consent-withdrawn face accounts return to `pending_review` until a new live check.
11. Dev-only simulations `minor` and `no_age` (refused outside the development provider).
12. The "Only show verified students" switch is offered only to verified students; the notice
    offers both choices with equal weight.
13. "Continue on your phone" reuses the existing one-time web link; the phone number is masked on
    screen; core Phase 30 strings are in the first download, the sign-up steps are lazy.
14. The privacy notice change is a draft document; `PRIVACY_NOTICE_VERSION` is not bumped (that
    would ask every user to accept unreviewed text).
15. Claim texts are not changed yet (true while the flag is off); replacements are ready.
16. The logger also redacts phone, ticket, device id, face image and score fields.
17. The admin app reports 1.1.0 (otherwise a 1.1.0 minimum would lock staff out).
18. The e2e stack keeps `FACE_SIGNUP_ENABLED=false` and min version 1.1.0; the face spec turns the
    stored flag on and off, so the old ID-first spec still runs unchanged.

From the owner fixes (2026-12-29):

19. Template saves are serialised by one global Postgres try-lock (not a blocking lock): the frame
    is decrypted before the transaction, a busy lock is retried 20 × 250 ms and then left to the
    next job run, and is not counted as a failure.
20. 6 tries with 1/2/4/8/16 min backoff (about half an hour) before "failed" and the alert; the
    job runs every minute, 50 rows at a time.
21. A same-face hit found while saving the template (another account's template appeared since
    the first search) goes to manual review as `duplicate` (or `banned_face`), never refused.
22. The moderator-approval path is unchanged: it already indexes the face inside the staff action
    and fails the action if that fails, so the moderator can simply retry.
23. Apps refresh the status every 30 s while it is "checking" (2 s while activating).
24. `FACE_SIGNUP_MIN_AGE_LOW` accepts 13–30; the default 18 is the launch value.
25. Claim replacements name the check ("college email, student ID or a live face check") and use
    the badge names; "Every member is verified" became "Every account is checked: …".
26. The CI e2e job limit went from 25 to 40 minutes (two Playwright passes of about 11 minutes);
    no test was removed or split out to make it fit.

### Owner actions (not done by me)

- Review and merge the PR (I never merge).
- Do **not** turn on `auth.face_signup.v1` / `FACE_SIGNUP_ENABLED` until every line of
  `docs/runbooks/launch-checklist.md` section 5a is ticked.
- Lawyer review of `docs/legal/privacy-notice-face-signup-draft.md`; then bump the notice version,
  in-app notice (en + hi) and store privacy labels together.
- Add the Grafana alerts `vouch-face-template-failed` / `-pending` when Grafana is set up, and
  read `docs/runbooks/face-signup.md`.
- Apply the replacements in `docs/legal/verified-students-claims.md` (app, landing, web meta, store
  listings); check the live store listings yourself.
- Native-speaker review of the Hindi strings.
- Buy and set up MSG91 and TRAI DLT; set the AWS IAM policy (add `DetectFaces`); set Render env.
- Ship the 1.1.0 mobile builds before raising `APP_MIN_SUPPORTED_VERSION` in production.
- Real-device tests on Android and iOS.
- Phase 29 is still open for its device test (not approved).

### Launch checklist (summary of `docs/runbooks/launch-checklist.md` 5a)

| Area     | What                                                                                                                                                                                                                                    |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TRAI DLT | Principal entity, sender header, approved transactional OTP template                                                                                                                                                                    |
| MSG91    | Funded account linked to the DLT entity/header/template; test SMS on a real number                                                                                                                                                      |
| AWS      | `vouch-face` IAM user with the liveness, compare, index, search, delete, collection actions **+ DetectFaces**; collection in ap-south-1; liveness client role; budget alert                                                             |
| Render   | `SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`, `PHONE_HMAC_SECRET`, PII key, `FACE_PROVIDER=rekognition`, `FACE_AWS_*`; `APP_MIN_SUPPORTED_VERSION=1.1.0` after the 1.1.0 store builds; `FACE_SIGNUP_ENABLED` stays false |
| Legal    | Notice approved and versioned; claims replaced; Hindi reviewed                                                                                                                                                                          |
| Devices  | Full face sign-up on Android and iOS; camera messages; phone hand-off                                                                                                                                                                   |
| Go       | Turn the stored flag on in the admin panel for a small rule first; watch SMS spend, sessions and the queue                                                                                                                              |

### Final commit and GitHub CI

- `6b8edab` (report commit): 10 of 10 checks passed on the pull-request run, including "Lint,
  format, boundaries, tests" and "Web build, bundle budget and end-to-end tests". The push run of
  the same commit passed every job but timed out in the e2e job's second Playwright pass at the
  25-minute limit (`a99df21` had timed out the same way). The job now takes 23–25 minutes, so
  its limit was raised to 40 minutes in `.github/workflows/ci.yml` (decision 26). The CI runs on
  `78cdf3b` and `940c67c` were cancelled by the next push, not failed; the first one did fail
  once on the web "victim help" test, fixed in `6b8edab`.
- Final commit: the commit that adds this section and the timeout change. GitHub CI on it is
  given in the PR comment and the chat summary, because a commit cannot record its own CI
  result.
