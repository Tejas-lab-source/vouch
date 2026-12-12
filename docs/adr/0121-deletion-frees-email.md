# ADR 0121: Deleting an account frees its email at once; bans block the email for good

Status: accepted — owner request, 2026-12-12 ("when someone deletes their account it should
delete straight away … if that person tries to sign up again, they should be able to"; "a banned
person must never be able to log in or create a new account from the same email").

Amends the Phase 5 decision 5 ("FORBIDDEN, 'This account is being deleted.', until erasure").

## Context

A deleted account kept its `email_hmac` on `identity.users` until the 30-day erasure, so signing
up again with the same email answered `FORBIDDEN`, which the clients showed as "Something went
wrong". The other modules already erase on `user.deleted.v1` as soon as the event is consumed.

## Decision

- `markDeleted` moves the email (and phone) HMAC from the account to a new table,
  `identity.deleted_accounts` (user id, HMACs, time; no address, no foreign key), and sets
  `users.email_hmac` to NULL (the column is now nullable; UNIQUE still holds for live accounts).
  The same email can sign up again at once as a new account (new user id, new public id).
- The migration backfills accounts already deleted, so they can sign up again on deploy.
- `user.banned.v1` takes the email HMAC from the account or, when the account is already deleted,
  from `deleted_accounts`, and records it in `banned_emails` (no expiry for a permanent ban). If
  the person already signed up again with that email, the new account's sessions are revoked.
- Verify-OTP checks `banned_emails` for every sign-in, not only for new sign-ups, so a banned
  email can neither sign in nor sign up while its ban lasts (for good when permanent). A banned
  account itself still gets the appeal-only token.
- The identity row of a deleted account (no email, no contact data) is still purged by the
  retention job after 30 days; legal holds and retained contacts are unchanged.

## Consequences

- `deleted_accounts` keeps the email HMAC of every deleted account indefinitely. The HMAC is
  pseudonymous personal data: the privacy notice should say that it is kept to enforce bans
  (lawyer to confirm the retention).
- A temporary ban still ends at its expiry; only permanent bans block the email for good.
- A new account made after a deletion is not itself banned by a later ban on the old account; it
  is signed out and cannot sign in again. Moderators can ban it too.
