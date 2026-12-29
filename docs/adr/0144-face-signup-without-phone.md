# ADR 0144: Face sign-up without the phone step (`FACE_SIGNUP_PHONE_REQUIRED`)

Status: accepted — Phase 31 (owner, 2026-12-29: "Approved: start Phase 31: face sign-up without
phone OTP (for now)"). Decisions taken without the owner under the Phase 31 non-stop rule are
listed in `docs/PROGRESS.md` ("Phase 31 run") and the completion report.

## Context

Phase 30 (ADRs 0138–0143) made phone + face the second sign-up route: SMS code → single-use
ticket → any email → details → reference photo → live check. SMS (MSG91) is a paid service and is
off on the free plan (`SMS_PROVIDER=off`), so face sign-up could not be offered at all. The owner
wants it offered now **without** the phone step, and wants to be able to switch the phone step
back on later **by settings only**, without deleting any phone code.

## Decision

1. **One setting.** `FACE_SIGNUP_PHONE_REQUIRED` (boolean, code default `true` = Phase 30 as
   today; `false` in `render.free.yaml`). `GET /v1/config` reports it as
   `faceSignup: { phoneRequired }` (additive, optional field).
2. **Availability** (`platform/face-signup.js`): with the phone step off, `SMS_PROVIDER` is not
   checked. The flag `auth.face_signup.v1`, `FACE_PROVIDER` and the minimum app version (≥ 1.1.0)
   still are. The production boot check refuses `FACE_SIGNUP_ENABLED=true` with SMS off **only
   when** the phone step is required. The staff status page shows the phone step.
3. **The rule is applied once, on the server, when the account is created** (`verifyOtp`):
   - phone step required → a valid ticket is required, exactly as in Phase 30
     (`SIGNUP_TICKET_INVALID` otherwise, without using up the email code or making an account);
   - phone step off → no ticket is needed; the sign-up still needs the installation id
     (`signupDeviceId`). A valid leftover ticket still attaches its verified phone; an invalid
     or expired one is ignored (the sign-up carries on without a phone). A banned phone or a
     phone already in use is still refused.
4. **Later steps never re-check the setting.** A face account (`verification_method='face'`) has
   passed the phone rule that applied when it was made, so the reference photo, the live check
   and the web fallback link do not ask it for a phone (`phoneStepDone` in `safety/path2.js`;
   `nextVerificationStep` on the clients). Changing the setting therefore never leaves anyone
   stuck or locked out. The college-email ID path (Phase 15A) still needs its phone as before.
5. **Phone sign-up endpoints refuse** (`FEATURE_DISABLED`) while the phone step is off, so no SMS
   is ever sent for sign-up. The code stays.
6. **Replacement abuse limits** for sign-ups without a phone (the phone was one account per
   number): at most `RATE_LIMIT_FACE_SIGNUP_DEVICE_DAY` (3) per installation id and
   `RATE_LIMIT_FACE_SIGNUP_IP_DAY` (20) per IP per 24 hours. They fail closed and are counted only
   after every other check has passed, just before the account is created. The device id is
   hashed in the key. Everything else stays: Turnstile and the email/IP/device limits on
   `POST /v1/auth/otp`, the separate biometric consent, 18+, liveness, the 95% match, duplicate and
   banned-face checks, the age rule, manual review, the student-ID locks and "Face verified".
7. **Moderators see "Phone not verified"** in the verification reviews queue and the user view
   (`phoneVerified`, additive). Features that need a verified phone still need one.
8. **Clients** (web and mobile) read `faceSignup.phoneRequired`: without the phone step they go
   from the short notice straight to the email (4 steps: email, details, photo, live check), and
   show no text about a phone or SMS code. The notice waits for the config before it continues.
   If the setting changes mid-sign-up they follow the server: `SIGNUP_TICKET_INVALID` without a
   ticket → "Sign-up now starts with a phone check" and the phone step; `FEATURE_DISABLED` on the
   phone step → carry on from the email.
9. **Legal drafts** (`docs/legal/privacy-notice-face-signup-draft.md`,
   `docs/legal/verified-students-claims.md`) carry both modes. Not published.
10. ID-card sign-up (`ID_CARD_FALLBACK`) and the college-email route are unchanged;
    `ID_CARD_FALLBACK` stays `false`.

## Consequences

- Face sign-up can be offered on the free plan with only `FACE_PROVIDER` (AWS) paid.
- Without the phone, one person can make more accounts with several emails and devices. The
  per-device and per-IP limits, Turnstile, and above all the face duplicate and banned-face
  checks (one account per face) limit this. The face check is now the main
  one-account-per-person control.
- Turning the phone step on later: `docs/runbooks/face-signup-phone.md`. Accounts made without a
  phone keep working.

## Alternatives rejected

- **Re-checking the phone rule at every step:** turning it on would lock out accounts made
  without a phone. Rejected (owner: "never leaves anyone stuck or locked out").
- **Deleting or forking the Phase 30 phone code:** rejected by the owner; one setting switches.
- **Trusting the client to skip the phone:** rejected; the server decides at account creation.
