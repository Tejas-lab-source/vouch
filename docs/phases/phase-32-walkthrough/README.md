# Phase 32 — first-time face sign-up walkthrough

Recorded with the e2e stack in the production free-plan setup (no phone step: `FACE_SIGNUP_PHONE_REQUIRED=false`,
`SMS_PROVIDER=off`; development face provider, so the live check is simulated), after the fixes.
Screenshots are at 2× device scale.

- `phone-*` — 390×844 touch screen, steps 01–13: sign-in, notice, email, code, details (empty, errors,
  filled), photo, photo chosen, live check, live check started, passed, onboarding.
- `laptop-*` — 1366×768, the same steps.
- `held-*` — a second sign-up whose face matched an existing account, so it is held for a person:
  `held-13-held-phone` and `held-14-held-laptop` show the held screen.
- `overview-*.jpg` — all steps on one image.
