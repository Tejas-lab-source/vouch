## Phase 31 — Face sign-up without phone OTP: Completion Report

**Summary:** students without a college email can now join with **any email + code → details
(18+, consents) → reference photo → live face check**, and need no SMS. This mode is set by
`FACE_SIGNUP_PHONE_REQUIRED=false`, as in `render.free.yaml`. After that, the path is the same as
Phase 30: an automatic pass is activated, and anything unclear goes to a person.

- **Settings only:** the owner turns the phone step back on by changing settings (SMS settings and
  `FACE_SIGNUP_PHONE_REQUIRED=true`). The runbook is `docs/runbooks/face-signup-phone.md`. No phone
  code was deleted.
- **Enforced by the server:** the server applies the phone rule when the account is created.
  Later steps never block a face account that was validly made without a phone.
- **Still off:** `auth.face_signup.v1` stays **off**. Nothing was merged or deployed, and no paid
  service was bought.
- **Not tested for real:** no real AWS, real SMS or real phones were used.

Branch `claude/phase-31-face-no-phone-1798549285`, from `main` `e471200`. Approval: "Approved: start
Phase 31", under the non-stop rule. Decisions are in `docs/PROGRESS.md` ("Phase 31 run"). ADR 0144.

### What was built

| Owner item                   | Where                                                                                                                                                                                                                |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Setting + config           | `FACE_SIGNUP_PHONE_REQUIRED` (env schema, default `true`; `false` in `render.free.yaml`; `.env.example`); `GET /v1/config` → `faceSignup.phoneRequired` (additive)                                                   |
| 2 Availability, boot, status | `platform/face-signup.js` skips `sms_off` when not required and returns `phoneRequired`; the production boot check needs SMS only when the phone step is required; the admin status shows "Phone step: required/off" |
| 2 Clients                    | web + mobile `FaceSignup`: the notice leads to the email, with 4 steps and no phone/SMS text; the sign-in button reads "Sign up with a face check"; the verify screen continues the count (`faceSignupSteps`)        |
| 2 verifyOtp, phone endpoints | the account is made without a ticket or phone (device id required); `signup/phone/otp` and `/verify` answer `FEATURE_DISABLED`, so no SMS is sent                                                                    |
| 3 Phase 30 unchanged         | with `true`, every Phase 30 test passes unchanged; the Phase 30 browser e2e passes                                                                                                                                   |
| 4 Server rule, no lock-out   | the rule is applied in `verifyOtp` only; `phoneStepDone` in `safety/path2.js` and `nextVerificationStep` treat a face account's phone step as done                                                                   |
| 5 "Phone not verified"       | verification reviews panel column; admin user view (`phoneVerified`, `verificationMethod`); features that need a verified phone still need one                                                                       |
| 6 Protections                | all kept. New limits for phone-less sign-ups: 3 per device and 20 per IP per day, fail closed                                                                                                                        |
| 7 Legal drafts               | both modes in `privacy-notice-face-signup-draft.md` (1a, 2a, 5a) and `verified-students-claims.md`; not published                                                                                                    |
| 8 Untouched                  | college-email and student-ID routes unchanged; `ID_CARD_FALLBACK=false`                                                                                                                                              |

### Tests added (none skipped, none weakened)

- **`apps/api/test/modules/phase31/face-no-phone.integration.test.js` (19 tests, real Postgres,
  Redis and S3).** The main instance runs with SMS off and the phone step off. Two more instances
  share the database and Redis: one requires the phone step with SMS on, one requires it with SMS
  off. The tests cover:
  - config and status;
  - a phone-less `pending_review` face account with its biometric consent and no SMS;
  - the phone endpoints refused;
  - the device id, consent, 18+ and college checks;
  - the device limit (the 4th sign-up is refused and no account is made);
  - a pass that activates;
  - spoof and other-face failures;
  - duplicate faces (reviewer sees "Phone not verified") and banned faces (override needed);
  - an age review;
  - student-only parts stay locked;
  - SMS off + phone required refused;
  - a client that skips or forges the ticket is refused, and its email code still works;
  - Phase 30 unchanged;
  - the setting changed mid-sign-up, in four cases;
  - the college-email route unchanged.
- **Platform unit tests** (`test/platform/face-signup.test.js`): SMS is ignored, the flag, FACE and
  version are still needed, and SMS off + phone required is refused.
- **Boot test** (`launch/paid-services-off.test.js`): production starts face sign-up with SMS off
  when the phone step is off.
- **Web** (`face-signup-no-phone.test.jsx`, 5 tests): the no-phone flow without a ticket, both
  mid-change directions, and the required mode.
- **features-core:** 4 tests.
- **Mobile:** 2 tests.
- **Admin:** 4 tests (status lines and the user view).

### Fixes found by the tests

1. **Admin panels returned 500.** The verification-reviews panel's 13th column went over the
   contract's 12-column limit. The limit was raised to 16: an additive widening, and the contracts
   diff is clean.
2. **Notice before the config loaded** (web and mobile). The Phase 30 text showed, and Continue
   went to the phone step even when it was off. Continue now waits for the config. The Phase 30
   web tests now wait for the button before clicking it.

### Checks (Node 24)

- **API suite** (real Postgres, Redis and S3): 1709 passed, 13 skipped, 0 failed.
  - The first full run had 1708 passed and 1 failed: the Phase 30 status test compared the staff
    status reply exactly, and the reply has the new additive `phoneRequired` field.
  - Its expectation now includes `phoneRequired: true` and checks `faceSignup` in the config. The
    file passes (16/16).
- **Playwright:** 32 passed, 1 skipped (the perf test), including both Phase 30 face specs.
- **Contracts:** 2090 passed. The generated files are up to date, and the contracts diff shows no
  breaking changes against `origin/main`.
- **Client suites:**

  | Suite         | Passed |
  | ------------- | ------ |
  | features-core | 162    |
  | web           | 84     |
  | mobile        | 70     |
  | admin         | 28     |
  | i18n          | 29     |
  | ui-web        | 25     |
  | ui-native     | 3      |
  | api-client    | 13     |
  | domain        | 37     |
  | realtime      | 14     |

- **Other checks:** typecheck 0 errors; lint 15/15; format clean; boundaries clean; secrets scan
  clean; `pnpm audit --prod` found no known vulnerabilities.
- **Bundle:** web initial JS is 197.2 KB of the 200 KB budget.
- **CI:** the first run on `84c1820` had two problems that predate Phase 31:
  - **Job time limit.** "Lint, format, boundaries, tests" was stopped at its 15-minute limit on
    the push run. It already takes 13–15 minutes and hit the limit on PR #61 too. The limit is
    now 25 minutes in `.github/workflows/ci.yml`, as Phase 30 did for the e2e job.
  - **Chat timing test.** `chat-load-smoke` (Phase 9) measured delivery p95 at 1093 ms against
    its 1000 ms target on the pull_request run. The same job passed on the push run of the same
    commit, and Phase 31 changes no chat code.

### Not tested

- Real AWS Rekognition, real MSG91 SMS and real phones (no paid services).
- **No-phone mode in the browser e2e:** the Playwright stack runs one API process with the phone
  step required. The no-phone mode is covered end to end on the real API stack, and by the web
  and mobile component tests. A second e2e API process was not added.
- Mobile flow interaction: the mobile tests are static renders, as in Phase 30. The flow logic is
  shared through features-core and tested there and on the web.

### Risks

- Without the phone, one person can make more accounts with several emails and devices. Turnstile,
  the per-device and per-IP limits, and the face duplicate and banned-face checks (one account per
  face) limit this. The face check is now the main one-account-per-person control.
- The legal drafts need the lawyer to decide whether one notice with both modes is acceptable.

### Next step

The owner reviews the PR. Do not merge, deploy or turn on `auth.face_signup.v1` until the launch
checklist (section 5a) and legal sign-off are done. Phase 29 stays open for its device test. No
new phase starts without "Approved: start Phase N".
