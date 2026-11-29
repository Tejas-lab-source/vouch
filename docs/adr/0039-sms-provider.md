# 0039 — SMS for phone codes (MSG91, TRAI DLT) and the no-DLT fallback

- Status: Accepted (owner, Phase 15A Start Plan and approval of 2026-11-28)
- Phase: 15A, Stage 3

## Context

Path 2 confirms a phone number by SMS. Every business SMS in India must be sent under a TRAI
DLT registration: an entity, a header and an approved template. The owner is registering
their own. The owner asked for a documented fallback if that registration is delayed.

## Decision

- **Port:** `SmsSender` in identity, `sendOtp({ to: E.164, code })`. `to` is always an Indian
  mobile number (`+91` and 10 digits from 6 to 9). Numbers are normalised the same way on the
  server and the clients.
- **Adapters:**
  - `dev` (the default) logs the code with only the last two digits of the number. Production
    refuses it.
  - `msg91` calls MSG91's Flow API with `fetch` (no SDK). It sends:
    - the template id (`MSG91_TEMPLATE_ID`, also as `DLT_TE_ID`)
    - the Principal Entity id (`DLT_ENTITY_ID`)
    - an optional header (`SMS_SENDER_ID`)
    - the auth key, only in the `authkey` header
  - A refusal or an HTTP error throws, so the code is never reported as sent.
- **Abuse limits** (SMS pumping):
  - 3 an hour and 6 a day per number (`RATE_LIMIT_PHONE_OTP_HOUR` / `_DAY`)
  - 6 a day per account
  - `SMS_DAILY_CAP` (2,000) on all SMS. It is counted before sending and **fails closed**:
    past the cap, or with Redis down, nothing is sent and the user gets
    `TEMPORARILY_UNAVAILABLE`.
  - Only Path 2 accounts can request codes. A number used by another account answers
    `PHONE_IN_USE`, and a banned number answers `ACCOUNT_BANNED`.
- **Storage:** the number is kept as `phone_hmac` (unique, `PHONE_HMAC_SECRET`) plus
  `phone_enc` (AES-GCM, ADR 0030). A banned account's phone HMAC is kept in
  `identity.banned_phones` while the ban lasts.
- **Alert:** reaching the cap logs `SMS daily cap reached`. A Grafana alert on it is added with
  the safety alerts in Stage 4.

### The fallback if DLT is delayed (documented only, not built)

The port also fits a provider that needs **no DLT registration of our own**:

- **Firebase Phone Auth:** Google sends the SMS under its own registered templates.
  - Dependencies: `firebase` (web) and `@react-native-firebase/auth` with
    `@react-native-firebase/app` (mobile; an EAS build and a config plugin), plus
    `firebase-admin` on the API to verify ID tokens.
  - Client changes: the client runs Firebase's verify flow (with reCAPTCHA or App Check) and
    sends the resulting Firebase ID token to a new `POST /v1/auth/phone/firebase`.
  - The API verifies the token with `firebase-admin` and takes `phone_number` from it.
  - So the `SmsSender` port would be replaced at the verification step by a
    `PhoneVerifier` port, and the existing `requestPhoneOtp` / `verifyPhone` would stay as the
    MSG91 path.
  - Cost to confirm: Firebase Phone Auth bills per verification SMS on the Blaze plan. The
    India rate is to be confirmed on the Firebase pricing page.
- **A provider using its own registered templates**, for example some MSG91 resellers or
  Twilio Verify:
  - This would be a fourth `SmsSender` adapter, with no client change.
  - Cost to confirm: Twilio Verify is the most expensive per message in India.

## Consequences

- With no keys, phone codes appear in the API log (dev). With `SMS_PROVIDER=msg91` and the
  three DLT values, real SMS are sent.
- Tests:
  - `test/modules/phase15a/providers.test.js`: the MSG91 request shape, refusals, and a real
    SMS when `MSG91_*` and `SMS_TEST_TO` are set
  - `test/modules/identity/use-cases.test.js`: "Path 2 identity", including the cap that fails
    closed
  - `test/modules/phase15a/path2.integration.test.js`: one account per number
