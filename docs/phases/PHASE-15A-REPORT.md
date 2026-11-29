# Phase 15A — Trust & Verification: Completion Report

Branch: `claude/lucid-rubin-foq2uj`. Built in six stages, each committed with CI green. The
plan is `docs/phases/PHASE-15A.md`, the stage log is in `docs/PROGRESS.md`, and the
decisions are ADRs 0029–0039.

**Status:** complete. Waiting for "Approved: Phase 15A complete".

## 1. What was built

| Stage          | What                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Foundations | PII encryption with an access log; single login, with live revocation on every request and socket; sign-in alerts and "this wasn't me" (ADRs 0030, 0031)                                                                                                                                                                                                                                            |
| 2. Path 1      | "College verified" and "ID verified" badges and the college chip; "Only my college"; graduation re-verification (ADRs 0029, 0038)                                                                                                                                                                                                                                                                   |
| 3. Path 2      | Personal email; phone code (MSG91 with DLT ids, or dev); separate biometric consent; reference photo; a short live face check (Rekognition in Mumbai, or dev); the web fallback link; one face, one account; ID front and back; the moderator's review; web and mobile screens; the native module (ADRs 0032, 0039)                                                                                 |
| 4. Safety      | Precise report categories; NCII "disable first" (2 h); suspected minor hidden at once; SLA alerts; restore and wrongful-report standing; eligible reporters and a burst detector; versioned chat scanning with precision; warnings; verification requests; appeals; conversation download; victim help (EN, HI); in-chat tips; screenshot protection; admin panels; Grafana alerts (ADRs 0033–0035) |
| 5. Legal       | Privacy notice `2026-12-draft`; biometric withdrawal; legal holds that defer erasure; contact data kept for `LEGAL_RETENTION_DAYS`; the lawful-request tool (two admins, watermark, 24 h, append-only); the public grievance and takedown form; retention docs; the SGI lawyer note (ADRs 0036, 0037)                                                                                               |
| 6. Hardening   | Role and abuse tests, a mutation check (10/10 killed), the Path 2 web e2e, a clean-clone build, screenshots                                                                                                                                                                                                                                                                                         |

**Tests at the end:**

| Suite             | Result                                                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| API               | 583 passed; 2 skipped (they need keys)                                                                                  |
| Contracts         | 705 passed                                                                                                              |
| Packages and apps | all pass                                                                                                                |
| Web e2e           | 17 passed                                                                                                               |
| Mutation check    | 10/10 killed                                                                                                            |
| Clean clone       | `pnpm install --frozen-lockfile`, typecheck, lint, boundaries, contracts, web and admin builds, package tests: all pass |
| Bundle            | web initial JS 180.9 KB of the 200 KB budget                                                                            |
| Mobile            | Expo export for Android and iOS succeeds                                                                                |

Every contract change is additive. `pnpm contracts:diff --base origin/main` reports no
breaking changes. Migrations are additive, except two widened CHECK constraints; each has a
down migration that maps the new values back.

## 2. Feature checklist

Legend: ✅ done · 🔑 built, but the real-provider run needs your keys · ⛔ blocked. Each row
names the test that proves it.

### Owner answers (section 9)

| Item                                                                                                                                                        | State | Proof                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NCII 2 h; takedown 3 h; grievance 7 d; urgent 36 h; acknowledgement 24 h (env, defaults)                                                                    | ✅    | `safety-rules.test.js` (deadlines), `legal.integration.test.js` (2 h and 3 h grievances)                                                                                                                               |
| 1a. Intimate image: disable first, with no human, in under a minute; the time recorded; restore; audit; wrongful restores give a warning, then a rate limit | ✅    | `safety-cases.integration.test.js` ("intimate image… under a minute… restores", "wrongful intimate-image reports")                                                                                                     |
| 1b. Impersonation: same handling; `fake_profile` + "photos are mine"; the public-form route                                                                 | ✅    | `safety-cases` ("impersonation"); `legal.integration` (public form disables at once)                                                                                                                                   |
| 1c. NCII alert at 1 h; no 12/20 h alerts for NCII                                                                                                           | ✅    | `safety-rules.test.js` (SLA alerts), `safety-cases` ("alerts staff… at 1 hour")                                                                                                                                        |
| 2. Rekognition Face Liveness in ap-south-1, behind a port (HyperVerge can be added behind it)                                                               | 🔑    | dev adapter: `path2.integration.test.js`; real: `providers.test.js` (skips without keys)                                                                                                                               |
| 2. "A short live face check" wording                                                                                                                        | ✅    | i18n `verify.face.title`; e2e `path2.spec.js`                                                                                                                                                                          |
| 2. Mobile web fallback: single use, 15 min, bound to the user and attempt; sign-up never blocked                                                            | ✅    | `path2.integration` ("web fallback link… single-use"), `features-core/test/verification.test.js`                                                                                                                       |
| 2. EAS build check in CI; Amplify versions pinned                                                                                                           | 🔑    | CI job `mobile-native` runs once the `EXPO_ACCESS_TOKEN` secret exists                                                                                                                                                 |
| 3. Best frame sealed until the decision (30 days at most); the same for `request_verification`                                                              | ✅    | `path2.integration` (frames); `path2Retention` and `releaseRequestFrames`                                                                                                                                              |
| 4. Banned users' templates kept while banned, deleted on unban or a won appeal; said in the consent and notice                                              | ✅    | `path2.integration` (unban deletes), `safety-cases` (appeal overturned), `privacy-notice.test.js`                                                                                                                      |
| 5. Lawful exports: two admins, the approver not the requester; refused with fewer (runbook); 24 h; watermarked                                              | ✅    | `legal.integration` ("lawful requests: refused with one admin…"), `roles.test.js` (append-only)                                                                                                                        |
| 6. Dependencies exactly as approved                                                                                                                         | ✅    | `package.json` pins (`@aws-sdk/client-sts` 3.1169.0, `@aws-amplify/ui-react-liveness` 3.7.0, `aws-amplify` 6.22.1, `@aws-amplify/ui-react` 6.15.6, `expo-screen-capture` 58.0.6; Swift liveness 1.6.0, Android 1.13.0) |

### Accepted items and extras

| Item                                                                                                    | State | Proof                                                                                                                |
| ------------------------------------------------------------------------------------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------- |
| Biometric withdrawal: deletes the template and reference photo; back to pending review; a warning first | ✅    | `legal.integration` ("withdrawing the biometric consent…"); web `WithdrawBiometric`, mobile `PrivacyScreen`          |
| Chat-scanning rules versioned in code, with tests and per-rule precision in admin                       | ✅    | `safety-rules.test.js`, `safety-cases` ("chat scanning… precision")                                                  |
| `SESSIONS_MAX` default 1                                                                                | ✅    | `single-login.integration.test.js`                                                                                   |
| "Only my college" off by default                                                                        | ✅    | `path1.integration.test.js`                                                                                          |
| Path 1 grad year asked at the next app open, with no hiding until given                                 | ✅    | `identity/graduation.test.js`, `path1.integration`                                                                   |
| Web screenshot warning text                                                                             | ✅    | `ConversationView` (`safety.screenshot.warning`)                                                                     |
| FLAG_SECURE only on chat, profile and photo screens                                                     | ✅    | `apps/mobile/src/shared/lib/screen-capture.js` used by ChatScreen, DiscoverScreen, ProfileScreen; Expo export passes |
| `SMS_DAILY_CAP` fails closed, plus a Grafana alert                                                      | ✅    | `hardening.integration` ("SMS pumping…"), `grafana.test.js`                                                          |
| SMS fallback (no own DLT) documented, not built                                                         | ✅    | ADR 0039                                                                                                             |
| Least-privilege face IAM user in ap-south-1; rotation documented                                        | ✅    | ADR 0032, `docs/OPERATIONS.md`                                                                                       |
| Mumbai price confirmed                                                                                  | ✅    | `docs/phases/PHASE-15A.md` cost table (US$0.018 per check)                                                           |
| SGI note for the lawyer                                                                                 | ✅    | `docs/legal/sgi-note.md`                                                                                             |

### Clarifications

| Item                                                                                                         | State | Proof                                                                             |
| ------------------------------------------------------------------------------------------------------------ | ----- | --------------------------------------------------------------------------------- |
| 1. Path 2 logs in with the personal-email OTP; personal emails never create or log into Path 1               | ✅    | identity "Path 2 identity" tests; `verify-otp` refuses `EMAIL_DOMAIN_NOT_ALLOWED` |
| 2. No-face photos are not rejected or held                                                                   | ✅    | `safety-rules.test.js` ("photos without a face")                                  |
| 3. Victim help: 1930, cybercrime.gov.in, the four steps; web and mobile; EN and HI (Hindi marked for review) | ✅    | `web/test/App.test.jsx`, e2e `path2.spec.js`, `i18n.test.js`                      |

### Plan items (stages 1–6)

| Item                                                                        | State                      | Proof                                                                                                                       |
| --------------------------------------------------------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| PII crypto and access log                                                   | ✅                         | `pii-crypto.test.js`                                                                                                        |
| Single login, live revocation, socket kick                                  | ✅                         | `single-login.integration`, `session-liveness.test.js`                                                                      |
| Sign-in alert email and push; "this wasn't me"                              | 🔑 (email)                 | `identity/use-cases.test.js`; real email needs `RESEND_API_KEY`                                                             |
| Badges and college chip                                                     | ✅                         | `path1.integration`                                                                                                         |
| Phone OTP via MSG91                                                         | 🔑                         | `providers.test.js` (MSG91 adapter with a fake fetch; the real send skips without keys)                                     |
| One face, one account (duplicates to review)                                | ✅                         | `path2.integration`                                                                                                         |
| Moderator review: scores, duplicates, logged image views                    | ✅                         | `path2.integration`                                                                                                         |
| Priority queue, eligible reporters, bursts                                  | ✅                         | `safety-cases`                                                                                                              |
| Warnings, appeals, verification requests, conversation download             | ✅                         | `safety-cases`                                                                                                              |
| In-chat tips                                                                | ✅                         | `domain.test.js`                                                                                                            |
| Lawful tool, legal hold, deferred erasure                                   | ✅                         | `legal.integration`                                                                                                         |
| Grievance form with acknowledgement and outcome emails                      | ✅ (dev email) / 🔑 (real) | `legal.integration`; real emails need `RESEND_API_KEY`, `EMAIL_FROM`                                                        |
| Turnstile on the public forms                                               | 🔑                         | dev captcha in tests; real needs `TURNSTILE_SECRET_KEY`                                                                     |
| Privacy notice `2026-12-draft`                                              | ✅                         | `privacy-notice.test.js`                                                                                                    |
| Retention jobs and `docs/data-model.md`                                     | ✅                         | `legal.integration` (package purge), `migrations.test.js`, `user-data.test.js`                                              |
| Authz matrix and abuse tests; mutation check; clean clone; e2e; screenshots | ✅                         | `security.integration.test.js` (every route), `hardening.integration.test.js`, `scripts/mutation-check.js`, `path2.spec.js` |

**Blocked: none.**

## 3. Owner checks after adding keys

Put every key in your local `.env` and in Render's environment. Never put a key in code or
in chat. In this table, ⚑ marks a secret.

| Feature                                                | Variables                                                                                                                                            |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Encryption (production refuses to start without these) | `PII_ENCRYPTION_KEY`⚑, `PHONE_HMAC_SECRET`⚑ (make them with `node scripts/gen-secrets.js`)                                                           |
| Face check                                             | `FACE_PROVIDER=rekognition`, `FACE_AWS_ACCESS_KEY_ID`⚑, `FACE_AWS_SECRET_ACCESS_KEY`⚑, `FACE_LIVENESS_CLIENT_ROLE_ARN`, `FACE_AWS_REGION=ap-south-1` |
| SMS                                                    | `SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`⚑, `MSG91_TEMPLATE_ID`, `DLT_ENTITY_ID`, `SMS_SENDER_ID`                                                       |
| Email                                                  | `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`⚑, `EMAIL_FROM`                                                                                             |
| Bot check                                              | `CAPTCHA_PROVIDER=turnstile`, `TURNSTILE_SECRET_KEY`⚑                                                                                                |
| Grievance officer                                      | `GRIEVANCE_OFFICER_NAME`, `GRIEVANCE_OFFICER_EMAIL`                                                                                                  |
| Mobile build                                           | `VOUCH_WEB_URL` (in EAS env, for the grievance link from the apps)                                                                                   |
| GitHub                                                 | the `EXPO_ACCESS_TOKEN` repository secret (the EAS build check)                                                                                      |

Then run these, each from the repository root.

1. Real face provider: liveness session, STS stream credentials, CompareFaces and search, in
   a `-test` collection. Real SMS to your own phone: also set `SMS_TEST_TO=+91XXXXXXXXXX` in
   `.env` (it is not committed). Vitest does not read `.env` by itself, so this loads it
   explicitly:

```bash
cd apps/api && node --env-file=../../.env node_modules/vitest/vitest.mjs run test/modules/phase15a/providers.test.js
```

Expect `5 passed` with all keys set. Without them it shows `3 passed | 2 skipped`.

2. The whole API suite (Docker must be running; it uses Testcontainers):

```bash
pnpm --filter @vouch/api test
```

3. Mutation check:

```bash
pnpm --filter @vouch/api test:mutation
```

4. The web end-to-end tests, including Path 2:

```bash
pnpm --filter @vouch/web e2e
```

5. On staging (Render), by hand:
   - Sign up with a personal email on a phone.
   - Complete the real live face check in the app. Use a dev build or TestFlight; Expo Go
     falls back to the web link.
   - Approve the review in the admin console and confirm the "ID verified" badge.
   - Send a grievance from `/grievance` and confirm the acknowledgement email arrives.
6. Grafana: sync the new alert rules (NCII overdue, NCII not disabled, SMS cap, grievance
   overdue).

```bash
node infra/grafana/sync.js
```

7. Before launch: the lawyer reviews:
   - `privacy-notice.js` (`2026-12-draft`)
   - ADRs 0032, 0033, 0036 and 0037
   - `docs/legal/sgi-note.md`
   - `docs/runbooks/lawful-requests.md`
   - the Hindi text in `packages/i18n/src/hi.js`

## 4. Decisions taken without the owner

Each is the stricter or simpler option, recorded in the ADR named.

1. **Reports name photos by card position (`photoIndexes`), not id.** Cards carry no photo
   ids. The server resolves positions at report time. This replaced an unreleased `photoIds`
   field before it reached `main` (ADR 0033).
2. **No staff audit entry for the automatic disable.** No staff member acts, so the time and
   source are recorded on the report row and in the outbox event instead. Every staff step
   after it is audited (ADR 0033).
3. **Burst rule:** at least 3 reporters whose accounts were created within 48 h of each
   other. Their reports are marked and do not hide automatically (ADR 0033).
4. **Investigation threshold:** 5 eligible reporters in 30 days turns a standard case into a
   priority case (ADR 0033).
5. **Chat-flag context** of dismissed flags is cleared after 30 days, and decided flags are
   deleted after a year. Precision counts are kept (ADR 0034).
6. **Verification requests:**
   - The check is matched against the main profile photo.
   - The student must give a separate biometric consent first, through a new endpoint,
     `POST /v1/me/consents/biometric`.
   - The deadline is 10 days.
   - (ADR 0035)
7. **Appeal tokens last 30 minutes and are kept in memory only** on web and mobile.
   `getAppealStatus` falls back to the latest appeal after an overturned ban is lifted
   (ADR 0035).
8. **Biometric withdrawal** also signs a student-ID account out everywhere (new revoke reason
   `reverify`) and hides its profile (`reverification`) until a new review is approved.
   Withdrawal under a legal hold keeps the data until release (ADRs 0032, 0036).
9. **A legal hold is placed when the request is recorded**, not at approval, so data is
   preserved while two admins decide. A rejection releases it (ADR 0036).
10. **Contact data after deletion:** the account row still loses it at deletion. A sealed copy
    is kept in `identity.retained_contacts` for `LEGAL_RETENTION_DAYS` (180, IT Rules
    3(1)(h)), and only the lawful tool reads it (ADR 0036). Lawyer to confirm.
11. **Erasure under a hold is deferred, not skipped:**
    - a new event `user.erasure_deferred.v1` hides the account at once
    - `user.deleted.v1` follows when the hold is released
    - chat conversations stay open but read-only in practice, because the deleted account
      can no longer sign in
    - (ADR 0036)
12. **Lawful packages are stored sealed in Postgres** (`admin.lawful_packages`), not in
    object storage, and deleted after 24 h. The disclosure record is append-only by grant
    and by trigger (ADR 0036).
13. **Grievances:**
    - 10 per IP an hour and 5 per address a day
    - the complainant's email is sealed
    - acknowledged at once, with retries every 5 minutes
    - deleted 1 year after closure
    - (ADR 0037)
14. **Privacy notice `2026-12-draft` is now the default** in the env contract,
    `.env.example` and `render.yaml`, because Path 2 collects biometrics. `2026-11-draft`
    stays, for students who accepted it. There are no production users yet. Whether existing
    beta accounts must re-consent is a question for the lawyer.
15. **Hindi covers the victim help screen only.** Other keys fall back to English. Marked for
    review in `hi.js`.
16. **Admin panels may fix list parameters** (`list.query`, additive), for the "Priority
    cases" panel.
17. **Two CHECK constraints were widened:** `reports_resolution_check` (adds `restore` and
    `request_verification`) and `verification_reviews_status_check` (adds `withdrawn`). Their
    down migrations map the new values back.
18. **A flaky identity test was fixed.** Random OTP codes matched inside log
    timestamps; codes are now matched as standalone numbers. The intent is unchanged.
19. **The Phase 10 auto-hide test now sets `REPORTER_MIN_ACCOUNT_DAYS=0` and a high burst
    threshold**, because its three reporter accounts are seconds old. Eligibility and bursts
    have their own tests.
20. **The mobile grievance link opens the web form** (`VOUCH_WEB_URL`) rather than a native
    copy of it.
21. **The mutation check is a script (`test:mutation`), not a CI step**, to keep CI time
    down. It takes about a minute.

## 5. Screenshots

In `docs/phases/assets`:

- `phase15a-web-path2-sign-up.png`, `-phone.png`, `-face-check.png`, `-waiting.png`
- `phase15a-web-victim-help.png`, `phase15a-web-victim-help-hi.png`
- `phase15a-web-grievance.png`
