# Runbook: face sign-up (Phase 30)

Phone + face sign-up stays **off** in production (`FACE_SIGNUP_ENABLED=false`, flag
`auth.face_signup.v1` off) until the launch checklist (section 5a) is done.

## Alert: "Face templates not saved after every retry" (critical)

`vouch_face_templates_failed > 0`. An automatically approved face sign-up is activated only after
its face template is saved (ADR 0140, amendment). These accounts tried 6 times (about 31 minutes
with backoff) and are waiting. Users see the neutral "We're checking your account".

1. Check the face provider: AWS Rekognition health, IAM (`rekognition:IndexFaces`,
   `SearchFacesByImage`), throttling, and the API logs for
   `face template not saved; staff alerted` (logs hold the error and face check id only).
2. Fix the cause. Nothing is lost: the sealed frame is kept until the template is saved.
3. Admin → **Face templates not saved** → **Retry now** for each row (moderator; audited as
   `verification.face_template_retried`). Retry is safe to repeat:
   - `saved`: the account is activated (identity) and the main photo is re-checked (profiles).
   - `review`: another account with this face exists; the account is now in Verification reviews.
   - `pending`: it failed again and is retried automatically (6 more tries).
4. The alert clears at the next minute tick once no check is `failed`.

## Alert: "Face templates waiting above 20 for 30 minutes" (warning)

`vouch_face_templates_pending > 20`. Retries are running but many approved sign-ups are waiting:
the provider is likely failing or throttled. Same checks as step 1. If it persists, consider
turning the flag `auth.face_signup.v1` off in Admin → Flags (new sign-ups stop; waiting ones keep
retrying).

## Alert: "SMS daily cap reached"

`vouch_sms_cap_reached = 1`: `SMS_DAILY_CAP` is refusing phone codes on **both** the Path 2 phone
step and the phone-first sign-up (one shared budget, owner fix 2). It returns to 0 after the next
code that is sent. Check for SMS pumping before raising the cap.

## Age rule

A face sign-up activates automatically only when the whole estimated age range is at least 18
(`FACE_SIGNUP_MIN_AGE_LOW`, default 18). Anything lower, or no estimate twice in a day, goes to
Verification reviews with reason `under_age` / `age_unavailable`. It is never refused
automatically and the estimate is never shown to the member.
