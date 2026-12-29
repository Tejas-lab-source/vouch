# Runbook: turning the phone (SMS) step of face sign-up on or off

ADR 0144. One setting, `FACE_SIGNUP_PHONE_REQUIRED`, decides whether face sign-up starts with an
SMS code. No code change and no data migration is needed either way.

| Setting | Sign-up                                                               | Needs                               |
| ------- | --------------------------------------------------------------------- | ----------------------------------- |
| `false` | Notice → any email + code → details → reference photo → live check    | `FACE_PROVIDER`, flag, app ≥ 1.1.0  |
| `true`  | Notice → phone + SMS code → any email + code → details → photo → live | the above **and** `SMS_PROVIDER` on |

Today (free plan, `render.free.yaml`): `FACE_SIGNUP_PHONE_REQUIRED=false`, `SMS_PROVIDER=off`.

## Turn the phone step on

1. **Buy SMS.** MSG91 account, DLT registration of the sender id and the sign-up template
   (as for Phase 15A/30). Note the daily cap you want (`SMS_DAILY_CAP`).
2. **Set the SMS settings** in Render (secrets through the dashboard or
   `docs/runbooks/deploy-secrets.md`, never in the repo): `SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`,
   `MSG91_TEMPLATE_ID`, `DLT_ENTITY_ID`, `SMS_SENDER_ID` (names as in `.env.example`) and `SMS_DAILY_CAP`.
3. **Set `FACE_SIGNUP_PHONE_REQUIRED=true`** in the same change. (Order does not matter for the
   boot check: production refuses `FACE_SIGNUP_ENABLED=true` with SMS off only while the phone
   step is required, so set the SMS settings first or together.)
4. **Legal:** the published privacy notice and claims must use the "phone step on" wording
   (`docs/legal/privacy-notice-face-signup-draft.md`, `docs/legal/verified-students-claims.md`),
   with a new notice version, in the same release. Store labels add Phone Number.
5. **Redeploy** the API (and worker). Clients need no new build: they read
   `GET /v1/config` → `faceSignup.phoneRequired`.
6. **Check:** Admin → face sign-up status says "Phone step: required" and "available" (no
   `sms_off` block). Sign up once with a test number. The `vouch_sms_cap_reached` gauge stays 0.

What happens to people already signing up or signed up:

- **Accounts made without a phone keep working.** Their photo, live check, review and sign-in
  never ask for a phone (the rule was applied when the account was made). Moderators still see
  "Phone not verified" for them.
- Someone with the email code in hand but no account yet is asked for the phone step
  ("Sign-up now starts with a phone check"); their email code is not used up.

## Turn the phone step off

1. Set `FACE_SIGNUP_PHONE_REQUIRED=false` and redeploy. `SMS_PROVIDER` may then be `off`.
2. Legal: the published texts must use the "phone step off" wording.
3. Check: Admin → face sign-up status says "Phone step: off". `POST /v1/auth/signup/phone/*`
   answer `FEATURE_DISABLED`; no SMS is sent for sign-up.

Effects: someone midway who already has a phone ticket keeps it (the verified number is attached
when the account is made); an expired ticket is ignored and they carry on without a phone. The
phone sign-in features that need a verified phone are unchanged.

## Limits without the phone step

Per installation id `RATE_LIMIT_FACE_SIGNUP_DEVICE_DAY` (3) and per IP
`RATE_LIMIT_FACE_SIGNUP_IP_DAY` (20) a day, counted when the account is made, failing closed if
Redis is down. Raise them only with a reason (a campus event on one network: raise the IP limit
for the day).

## Rollback

Each direction is undone by setting the value back and redeploying. No data is changed by the
setting.
