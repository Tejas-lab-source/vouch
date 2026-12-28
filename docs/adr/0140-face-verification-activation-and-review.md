# ADR 0140: Face verification, automatic activation and manual review

Status: accepted — owner approved (Phase 30, D3, D5, D7, decisions 6 and 8, correction A5; 2026-12-28).

## Decision

- Steps after sign-up: the **reference photo** (sealed, D5: never shown, never a profile photo),
  then the **live check** (Rekognition Face Liveness), compared with the reference photo
  (`CompareFaces`), searched against existing templates (`SearchFacesByImage`) and an age-range
  estimate (`DetectFaces`).
- **Automatic activation** only when all hold (D7): liveness ≥ `LIVENESS_MIN_CONFIDENCE` (90),
  match ≥ `FACE_MATCH_SIMILARITY` (95), no other account's face ≥ `FACE_DUPLICATE_SIMILARITY`
  (90), no banned face, and the age estimate clearly 18+. Then `verification.face_passed.v1`
  activates the account and indexes the template.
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
