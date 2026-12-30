# Launch checklist (closed beta, first campus)

Run top to bottom before opening production to testers (roadmap Phase 15, step 9). Tick each
line with the date and who checked it; paste evidence (a link, a screenshot name, a log line)
in the last column. Nothing here involves pasting a secret anywhere.

Owner checklist items (A1, B2, …) are in `docs/phases/PHASE-15.md`; resources and names are in
`docs/infrastructure.md`.

## 1. Accounts and configuration

| ✓   | Check                                                                                                                                                                    | Evidence |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| ☐   | Domain on Cloudflare; DNS records as in `docs/infrastructure.md` (API record DNS-only)                                                                                   |          |
| ☐   | Render Blueprint created; every `sync: false` value set, staging and production separately                                                                               |          |
| ☐   | First staging deploy: migrations ran as Render's login (CREATEROLE confirmed), `/ready` is `ready`                                                                       |          |
| ☐   | GitHub environments `staging` and `production` with their secrets and variables; owner is a required reviewer on `production`                                            |          |
| ☐   | The deploy workflow's "Check deploy secrets and variables" step passes in both environments (list: `deploy-secrets.md`)                                                  |          |
| ☐   | R2 buckets, the 1-day `uploads/` lifecycle rule, upload CORS, and the CDN rule serving `photos/` only (check: a `backups/` and an `id-cards/` URL on the CDN return 403) |          |
| ☐   | Pages projects for web, admin and landing, with custom domains; admin WAF allows only `ADMIN_IP_ALLOWLIST` (check from another network: 403)                             |          |
| ☐   | Resend domain verified (SPF, DKIM, DMARC pass in a received email's headers)                                                                                             |          |
| ☐   | Turnstile site keys set; sign-up shows the widget on web and mobile                                                                                                      |          |
| ☐   | Rekognition: one real photo through moderation on staging (approved), and one rejected; pricing noted                                                                    |          |
| ☐   | Sentry: a test error from the API, web, admin and mobile appears with the release and a readable stack (source maps)                                                     |          |
| ☐   | Grafana: both scrape jobs up; traces arrive; a real contact point (email or Telegram, `alerts-setup.md`); `node infra/grafana/sync.js` run and names it                  |          |
| ☐   | Free-tier usage notifications at 80% set in Sentry, Grafana Cloud, Resend, Cloudflare (R2) and Expo                                                                      |          |
| ☐   | Staging holds only the synthetic seed (no production data)                                                                                                               |          |

## 2. Deploy pipeline

| ✓   | Check                                                                                    | Evidence |
| --- | ---------------------------------------------------------------------------------------- | -------- |
| ☐   | A push to `main` deployed staging; smoke suite and browser checks passed (run link)      |          |
| ☐   | Promotion approved; production deployed the same commit; the 10-minute watch passed      |          |
| ☐   | Rollback rehearsed on staging (`rehearse_rollback`), logs linked                         |          |
| ☐   | Smoke suite passes against production: `node scripts/smoke.js --api … --web … --admin …` |          |

## 3. Backups and alerts

| ✓   | Check                                                                                                   | Evidence |
| --- | ------------------------------------------------------------------------------------------------------- | -------- |
| ☐   | The nightly backup ran in production (`vouch-backup` logs; `vouch_backup_age_seconds` under 26 h)       |          |
| ☐   | Restore drill on Render into a scratch database (`restore-drill.md`), logged in `restore.md`            |          |
| ☐   | Scratch drill database deleted afterwards                                                               |          |
| ☐   | Test alert received by the owner (`node infra/grafana/sync.js --test-alert`, then `--clear-test-alert`) |          |
| ☐   | Dashboards show data: overview and one module (screenshots in the report)                               |          |

## 3a. Stabilisation (Phase 27)

| ✓   | Check                                                                                                                     | Evidence |
| --- | ------------------------------------------------------------------------------------------------------------------------- | -------- |
| ☐   | Production `max_connections` confirmed (`SHOW max_connections`) and the pool sizes in `docs/ops/database.md` fit under it |          |
| ☐   | The two Phase 27 indexes exist in production (`docs/ops/database.md`; pre-create CONCURRENTLY on a large table)           |          |
| ☐   | Redis `maxmemory-policy` is `noeviction` on the key value store; memory gauge under 70% (`docs/ops/redis.md`)             |          |
| ☐   | Flags reviewed in the admin Flags page; `club.feed` and new-surface flags are off unless intended (`docs/ops/flags.md`)   |          |
| ☐   | Scaling triggers read and owner knows the first step (`docs/ops/scaling-plan.md`)                                         |          |

## 4. The first campus

| ✓   | Check                                                                                                                                            | Evidence |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| ☐   | `college-add.js` run in production for JIIT Noida with its exact student email domain, `--invite-only`                                           |          |
| ☐   | A sign-up without an invite code is refused (`INVITE_CODE_REQUIRED`); with one it succeeds                                                       |          |
| ☐   | Invite codes created (`invite-create.js`) and handed to testers                                                                                  |          |
| ☐   | Moderator accounts created with `admin-create.js`; each signed in with TOTP from an allowed IP                                                   |          |
| ☐   | Privacy notice: the legally reviewed version is published and `PRIVACY_NOTICE_VERSION` points at it (C2)                                         |          |
| ☐   | Terms of use published and linked from the landing page (C3)                                                                                     |          |
| ☐   | Grievance officer and company details on the landing page and privacy notice (C1)                                                                |          |
| ☐   | Store privacy answers reviewed and submitted (`docs/store/privacy-labels.md`): App Store App Privacy, Play Data safety, the account-deletion URL |          |

## 5. Real use, on production

| ✓   | Check                                                                                 | Evidence |
| --- | ------------------------------------------------------------------------------------- | -------- |
| ☐   | A real sign-up on the web (OTP email received from Resend)                            |          |
| ☐   | A real sign-up on Android (internal testing build)                                    |          |
| ☐   | A real sign-up on iOS (TestFlight build)                                              |          |
| ☐   | Two test accounts match and chat in real time                                         |          |
| ☐   | A push notification received on a phone                                               |          |
| ☐   | A report filed from the app and processed in the admin console (with its audit entry) |          |
| ☐   | Gateway memory per socket re-measured on Render (Phase 9 note)                        |          |
| ☐   | The test accounts are deleted from production afterwards                              |          |

## 5a. Face sign-up (Phase 30–32; before `auth.face_signup.v1` goes on)

Face sign-up stays off (`FACE_SIGNUP_ENABLED=false`, no stored flag) until every line is ticked.
The admin Flags panel shows "Face sign-up: available / not available" with each block
(`flag_off`, `face_off`, `app_version`, `privacy_notice`, `private_bucket` in production without
`R2_PRIVATE_BUCKET` (ADR 0146), and `sms_off` only while the phone step is required). **The free plan runs the no-phone route** (`FACE_SIGNUP_PHONE_REQUIRED=false`, Phase
31–32): email code + reference photo + live face check. The rows marked _phone step only_ are not
needed for it. Exact settings and their order: `docs/runbooks/face-signup.md`.

| ✓   | Check                                                                                                                                                                                                                                                                                                                | Evidence |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| ☐   | _Phone step only:_ **TRAI DLT** principal entity, sender header and OTP template approved                                                                                                                                                                                                                            |          |
| ☐   | _Phone step only:_ **MSG91** funded and linked to DLT; a test SMS received; Render `SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`                                                                                                                                                                       |          |
| ☐   | **AWS (ap-south-1):** IAM user `vouch-face` has `CreateFaceLivenessSession`, `GetFaceLivenessSessionResults`, `CompareFaces`, `IndexFaces`, `SearchFacesByImage`, `DeleteFaces`, `CreateCollection`, `DescribeCollection` **and `DetectFaces`** (Phase 30, decision 9); budget alert on                              |          |
| ☐   | **AWS:** the face collection exists; the liveness client role (`FACE_LIVENESS_CLIENT_ROLE_ARN`, only `rekognition:StartFaceLivenessSession`) works from a real phone                                                                                                                                                 |          |
| ☐   | **Render:** `FACE_AWS_ACCESS_KEY_ID`, `FACE_AWS_SECRET_ACCESS_KEY`, `FACE_LIVENESS_CLIENT_ROLE_ARN` set **before** `FACE_PROVIDER=rekognition`; thresholds left at 95 / 90 / 90 and 3 attempts a day; `PII_ENCRYPTION_KEY` set                                                                                       |          |
| ☐   | **Storage (ADR 0146):** a private bucket (no public access) exists and Render `R2_PRIVATE_BUCKET` names it; after a test sign-up, the bucket holds only `verification/….enc` objects and the public bucket has no new `verification/` object                                                                         |          |
| ☐   | **Render (Phase 32):** `FACE_DAILY_CAP=100` (recommended to start; code default 200); the alert "Face checks paused: FACE_DAILY_CAP reached" routes to on-call                                                                                                                                                       |          |
| ☐   | **Render:** `FACE_SIGNUP_MIN_AGE_LOW` left at 18 (a face sign-up whose estimated age range starts lower goes to a person)                                                                                                                                                                                            |          |
| ☐   | **Render:** `APP_MIN_SUPPORTED_VERSION=1.1.0` (web and admin send 1.1.0; on mobile only after the 1.1.0 builds are live in both stores)                                                                                                                                                                              |          |
| ☐   | **Render (Phase 32):** face settings are `sync: false` in `render.free.yaml`, so a Blueprint sync does not reset them; check the values in the dashboard after any sync                                                                                                                                              |          |
| ☐   | **Cloudflare Pages (Phase 32):** the web build runs `node scripts/pages-headers.js apps/web/dist --app web …` (it does today); after the deploy, `curl -sI https://app.<domain>` shows `camera=(self)` and the CSP has `cdn.liveness.rekognition.amazonaws.com` and `streaming-rekognition.ap-south-1.amazonaws.com` |          |
| ☐   | **Grafana:** alerts "Face templates not saved after every retry", "Face templates waiting above 20", "Held account waiting for a moderator over 30 minutes" and "Face checks paused" are synced and route to on-call (`docs/runbooks/face-signup.md`)                                                                |          |
| ☐   | **Notice:** `PRIVACY_NOTICE_VERSION` unset or `2026-12-draft-5` (the default; names the operator from `packages/i18n/src/operator.js`, no placeholder); store privacy labels updated (`docs/store/privacy-labels.md`)                                                                                                |          |
| ☐   | **Lawyer review (required before any public marketing and before opening to more colleges):** a lawyer has reviewed notice `2026-12-draft-5` (`docs/legal/privacy-notice-face-signup-draft.md`) and the public claims; the visible "draft" label is removed only after this                                          |          |
| ☐   | **Claims:** rows 1–11 and 14 of `docs/legal/verified-students-claims.md` are applied (Phase 32, flag-neutral); the owner checked the store listings (row 13)                                                                                                                                                         |          |
| ☐   | **Hindi:** `hi-face.js`, the Phase 32 claim texts and the Phase 30 core keys reviewed by a native speaker                                                                                                                                                                                                            |          |
| ☐   | **Real devices:** a full no-phone face sign-up in Chrome (Android), Safari (iPhone) and Chrome/Firefox/Safari (laptop); camera denied / no camera / busy / poor light / sideways messages seen; an in-app browser shows "open in Chrome, Safari or Firefox"; "Continue on your phone" works                          |          |
| ☐   | **Moderation:** a staff member has worked the "Face sign-up reviews" queue and a student-ID upgrade with a college correction (audit entry seen)                                                                                                                                                                     |          |
| ☐   | Then: turn the flag on in the admin Flags panel (not the env) **with no rules** (any rule turns it off for everyone; Admin warns); limit numbers with `FACE_DAILY_CAP`; watch face sessions, AWS spend and the review queue for a week                                                                               |          |

## 6. Go

| ✓   | Check                                                                           | Evidence |
| --- | ------------------------------------------------------------------------------- | -------- |
| ☐   | Every line above is ticked                                                      |          |
| ☐   | The owner announces the beta to the first testers                               |          |
| ☐   | The first week: the dashboards are checked daily; ADR 0028 step-down data noted |          |
