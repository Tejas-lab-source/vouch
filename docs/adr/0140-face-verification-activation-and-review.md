# ADR 0140: Face verification, automatic activation and manual review

Status: accepted — owner approved (Phase 30, D3, D5, D7, decisions 6 and 8, correction A5; 2026-12-28).

## Decision

- Steps after sign-up: the **reference photo** (sealed, D5: never shown, never a profile photo),
  then the **live check** (Rekognition Face Liveness), compared with the reference photo
  (`CompareFaces`), searched against existing templates (`SearchFacesByImage`) and an age-range
  estimate (`DetectFaces`).
- **Automatic activation** only when all hold (D7): liveness ≥ `LIVENESS_MIN_CONFIDENCE` (90),
  match ≥ `FACE_MATCH_SIMILARITY` (95), no other account's face ≥ `FACE_DUPLICATE_SIMILARITY`
  (90), no banned face, and the whole estimated age range at least 18 (owner fix 3: `ageHigh`
  ≥ `MODERATION_MINOR_AGE` **and** `ageLow` ≥ `FACE_SIGNUP_MIN_AGE_LOW`, default 18, face sign-up
  only; photo moderation unchanged). Then the face template is saved and only then
  `verification.face_passed.v1` activates the account (below).
- **Manual review (D3, A5):** a duplicate or banned face, an unclear or under-age estimate, an IAM
  denial or a missing result never auto-activates; the account waits for a moderator. A provider
  error does not use an attempt and may be retried; repeated errors go to review. The member is
  never told the age estimate or the reason (only "We're checking your account").
- Limits: 3 failed attempts a day (`FACE_CHECK_ATTEMPTS_PER_DAY`), 10 sessions a day
  (`FACE_SESSIONS_PER_DAY`).
- An unbanned face account redoes the live check before it is active again (decision 8).
- **Clients:** after the check passes the apps poll the status until the account is active, then
  refresh the session (the access token said "waiting for review") and reset cached queries
  before entering onboarding (found by the Phase 30 browser test).

## Amendment: the face template is saved before activation (owner fix 1)

Before this fix the account was activated in the approval transaction and the template was
indexed afterwards with the error only logged, so a provider failure left an active account with
no template (its main photo stuck at `no_template`, invisible to duplicate search).

- The approval transaction records the decision and marks the check `template_status =
'pending'`; the sealed frame stays. `saveTemplate` runs once straight away and then from the
  `safety.faceTemplateTick` job (every minute), with a backoff of 1, 2, 4, 8 and 16 minutes.
- **One saver at a time** for every account (`pg_try_advisory_xact_lock`; a busy saver waits
  250 ms and tries again, up to 20 times, then leaves it to the tick without counting a
  failure). Inside the lock it searches the collection: a face of **another** account → manual
  review (`duplicate`, or `banned_face`), never activated; a face already indexed under **this**
  account (a crash between `IndexFaces` and the row) is adopted, never indexed twice; otherwise
  `IndexFaces`. The template row, `template_status = 'saved'` and `verification.face_passed.v1`
  are written in one transaction, so identity activates the account and profiles re-checks the
  main photo only once the template exists. The frame object is deleted after the commit;
  retention removes it if that fails.
- The frame is opened (and its access logged) **before** the transaction, so no nested
  transaction waits behind the lock.
- **After 6 failed tries** the check is `failed`: the tick stops, a value of
  `vouch_face_templates_failed` above 0 raises a critical Grafana alert, and staff use the admin panel **"Face templates not
  saved"** (`GET /v1/admin/face-templates/failed`, `POST /v1/admin/face-templates/{id}/retry`,
  moderator, audited `verification.face_template_retried`). Retry is safe to repeat.
  `vouch_face_templates_pending` warns above 20 for 30 minutes.
- Meanwhile the status says `accountCheck: 'checking'` (the neutral "We're checking your
  account"); the apps poll every 30 s while checking and every 2 s while activating.
- Not changed: a moderator's approval of a face review indexes the template as before (a person
  decided, the account is activated by that decision).
