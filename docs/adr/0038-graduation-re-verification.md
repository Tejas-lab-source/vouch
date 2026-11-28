# 0038 — Graduation re-verification

- Status: Accepted (owner, Phase 15A Start Plan and approval of 2026-11-28)
- Phase: 15A, Stage 2

## Context

A college email proves enrolment at sign-up, not forever. The owner asked for:

- the graduation year at sign-up
- a reminder before graduation
- the profile hidden after graduation until the student confirms again with a college email

Existing accounts are asked for the year at their next app open, and nothing is hidden until
they give it.

## Decision

- **Rules** (`identity/domain/graduation.js`):
  - The year ends at 00:00 IST on `GRADUATION_DATE` (default `07-01`) of `grad_year`.
  - `due_soon` starts `GRADUATION_REMINDER_DAYS` (30) before; `lapsed` starts at the end.
  - ID-verified accounts are `not_applicable`. Without a year, the state is `needs_grad_year`.
- **Sign-up:** with `SIGNUP_REQUIRE_GRAD_YEAR` (default true), a college-email sign-up must give
  a year whose end is still ahead. This is checked **before** the code is used, so a mistake
  never burns the code. The contract field stays optional for old clients.
- **Older accounts:** `POST /v1/me/grad-year`, accepted once (`GRAD_YEAR_ALREADY_SET` after that).
  A year already past starts re-verification at once.
- **Daily job** `identity.graduationTick` (07:07 IST):
  - It moves accounts to `due_soon` or `lapsed` (500 per batch, up to 20 batches) and emits
    `user.graduation_changed.v1`.
  - Profiles consumes `lapsed` (hide, reason `graduation`) and `ok` (lift that reason).
  - Notifications pushes a reminder for `due_soon` and `lapsed`. These are account notices:
    no preference turns them off.
- **Re-verification:**
  - `POST /v1/me/reverify/otp` takes any address of the account's own college: the student may
    have a new one. Other colleges get `EMAIL_DOMAIN_NOT_ALLOWED`. It is rate-limited (3 per
    15 minutes per account) and needs a live session.
  - `POST /v1/me/reverify` takes the code plus a new year that is still ahead. The code's key
    is per account (`reverify:{userId}:{emailHmac}`), so a sign-in code can never re-verify.
    The sign-in email does not change.
- **Hidden reasons:** `profiles.profiles.hidden_reasons`.
  - A profile stays hidden while any reason remains.
  - A moderator's unhide lifts only report reasons, and re-verifying lifts only `graduation`.
  - Either way, one never undoes the other.
- **Clients:** a banner above Matches and Chats (web and mobile) asks for the year or runs the
  email → code → year flow. Sign-up has a graduation-year choice.

**Deviation from the Start Plan:**

- The plan named `profile.graduation_due.v1` from profiles.
- Identity owns `grad_year`, so the event is `user.graduation_changed.v1` from identity, and
  profiles and notifications consume it.

## Consequences

- A student who graduates disappears from decks on graduation day until they confirm.
  `GRADUATION_DATE` is per deployment, not per college. Per-college dates are a follow-up.
- Tests:
  - `test/modules/identity/graduation.test.js`: the rules, the job, re-verification
  - `test/modules/profiles/hidden-reasons.test.js`
  - `test/modules/phase15a/path1.integration.test.js`: lapse, hide, re-verify, show
