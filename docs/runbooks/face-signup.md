# Runbook: face sign-up (Phase 30–32)

Face sign-up stays **off** in production (`FACE_SIGNUP_ENABLED=false`, flag
`auth.face_signup.v1` off) until the launch checklist (section 5a) is done. On the free plan it runs
**without the phone step** (Phase 31–32): email code → details and consents → reference photo →
live face check. No SMS, DLT or MSG91 is needed.

## Render settings for the no-phone route (Phase 32), in this order

Names and values only; secrets are pasted from the password manager, never into a file or chat.
Each face setting is `sync: false` in `render.free.yaml`, so a Blueprint sync never resets it.

1. `FACE_AWS_ACCESS_KEY_ID` = the `vouch-face` access key id (secret)
2. `FACE_AWS_SECRET_ACCESS_KEY` = its secret (secret)
3. `FACE_LIVENESS_CLIENT_ROLE_ARN` = `arn:aws:iam::<account>:role/vouch-face-liveness-client`
4. `FACE_AWS_REGION` = `ap-south-1` (already in the file)
5. `FACE_DAILY_CAP` = `100` (recommended to start; the code default is 200)
6. `APP_MIN_SUPPORTED_VERSION` = `1.1.0`
7. `FACE_SIGNUP_PHONE_REQUIRED` = `false` (already in the file)
8. `FACE_PROVIDER` = `rekognition` — only after 1–3 (a missing key stops the API starting)
9. `PRIVACY_NOTICE_VERSION`: leave it unset (the default is `2026-12-draft-5`, which names the
   operator from `packages/i18n/src/operator.js`), or set it to `2026-12-draft-5`. Never pin an older
   version: face sign-up stays closed (`privacy_notice`) under any notice that does not describe it
   or still has a placeholder.
10. `R2_PRIVATE_BUCKET` = a storage bucket with **no public access** (ADR 0146), for example
    `vouch-private`, created first in the storage dashboard (Supabase: Storage → New bucket, public
    off). Every reference photo, live-check frame and ID image is encrypted by the API and stored
    only there. Without it production shows the block `private_bucket` and face sign-up stays
    closed.
11. Deploy, check `/health`, then Admin → Flags shows only the block `flag_off`.
12. Last: Admin → Flags → `auth.face_signup.v1` on **with no rules**. Sign-up happens before anyone
    is signed in, so no rule can ever match: any rule (percent, college, cohort, users, platform,
    version) turns face sign-up off for everyone. Admin shows a warning if the flag has rules. To
    limit numbers, lower `FACE_DAILY_CAP` instead. Keep `FACE_SIGNUP_ENABLED=false` in Render: the
    stored flag is the switch.

**Lawyer review** of the notice (`2026-12-draft-5`, still marked draft) is required before any
public marketing of face sign-up and before opening Vouch to more colleges.

## A photo is refused (ADR 0146)

The app shows the reason. The API logs `request rejected` with the error `code` and status, and a
storage failure also as `storage write failed` / `verification image not stored` with `code`,
`where` and the error's name; never the image, its key or the member.

- `FILE_TOO_LARGE` / `UNSUPPORTED_MEDIA_TYPE` (`format: heic`): the member picks another photo
  (the apps shrink and convert photos first, so this is rare).
- `STORAGE_UNAVAILABLE` (503): the API could not write to storage. Check the storage dashboard,
  `R2_ENDPOINT`, the access key and that `R2_PRIVATE_BUCKET` exists. Nothing plain was stored.
- `TEMPORARILY_UNAVAILABLE` "Too many photos": more than 10 images at once on one instance; the
  member tries again in a minute.

## Switching off quickly

- **Fastest (seconds, no deploy):** Admin → Flags → `auth.face_signup.v1` **off**. New face sign-ups
  stop at once (`FEATURE_DISABLED`); accounts already made, held reviews and ID upgrades keep working.
- **All live face checks (one deploy, ~2 minutes):** Render `FACE_PROVIDER=off`. Face checks refuse
  everywhere (sign-up, phone link, moderator requests); nothing is deleted.
- **Cost brake:** lower `FACE_DAILY_CAP` (e.g. `20`); over it, starts get "paused, try again tomorrow".
- Never delete the collection or the AWS keys to switch off: templates of banned faces are needed.

## Alert: "Face checks paused: FACE_DAILY_CAP reached"

`vouch_face_cap_reached > 0`. The whole service used today's `FACE_DAILY_CAP` live face sessions
(counted in Redis before AWS is called, rebuilt from Postgres if Redis loses it, refused if Redis is
down). New starts get "Face checks are paused for today" until midnight UTC. Check Admin for a wave of
new face accounts from one place (abuse) before raising the cap. Note: on the free plan the gauges
update only while the server is awake.

## Alert: "Held account waiting for a moderator over 30 minutes"

`vouch_verification_review_oldest_seconds > 1800`. Someone is waiting in Admin → Verification
reviews (face sign-up held for a duplicate, banned face or age, or a student ID). Work the queue;
every held account is listed there whatever the reason.

## A check left open (closed page, server sleep or restart)

A face check whose result was never read is closed by the minute tick after 30 minutes as
`abandoned`: it does not use one of the person's 3 daily attempts, any frame it reserved is deleted,
and nobody is activated by it. The person just starts a new check from the verify screen, which
always resumes at the right step after signing in again.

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
