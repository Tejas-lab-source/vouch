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

### Test counts (all run on Node 24 in this container)

| Suite                                      | Result                                                                            |
| ------------------------------------------ | --------------------------------------------------------------------------------- |
| API (full, Testcontainers)                 | **1667 passed, 13 skipped, 0 failed** (203 files)                                 |
| — of which Phase 30 API tests              | signup 16, face 15, student-lock 8, discovery 5, platform face-signup 6, logger 3 |
| Contracts                                  | 2080 passed                                                                       |
| features-core                              | 157 passed (22 files)                                                             |
| i18n                                       | 29 passed                                                                         |
| domain                                     | 37 passed                                                                         |
| api-client / realtime / ui-web / ui-native | 13 / 14 / 25 / 3 passed                                                           |
| Web (unit)                                 | 79 passed                                                                         |
| Mobile (unit, static render)               | 68 passed                                                                         |
| Admin                                      | 24 passed                                                                         |
| Web browser tests (Playwright, real API)   | **32 passed, 1 skipped** (33), incl. 2 new Phase 30 tests                         |
| Typecheck / lint                           | clean / 15 of 15 tasks                                                            |
| Boundaries                                 | no violations (1374 modules)                                                      |
| Contracts diff vs `origin/main`            | no breaking changes                                                               |
| Secrets scan                               | no findings                                                                       |
| Web initial JS                             | 197.0 KB of the 200 KB budget                                                     |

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

### Owner actions (not done by me)

- Review and merge the PR (I never merge).
- Do **not** turn on `auth.face_signup.v1` / `FACE_SIGNUP_ENABLED` until every line of
  `docs/runbooks/launch-checklist.md` section 5a is ticked.
- Lawyer review of `docs/legal/privacy-notice-face-signup-draft.md`; then bump the notice version,
  in-app notice (en + hi) and store privacy labels together.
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
