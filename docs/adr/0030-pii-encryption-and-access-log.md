# 0030 — PII encryption and decryption logging

- Status: Accepted (owner, Phase 15A Start Plan and approval of 2026-11-28)
- Phase: 15A, Stage 1 (used by Stages 3–5)

## Context

Until Phase 15A Vouch stored no email: only `email_hmac`. Phase 15A needs contact data that
can be read for a few purposes (login alerts, appeals, lawful requests, grievances), phone
numbers for Path 2, and verification images (the reference photo, ID cards, the best
liveness frame). DPDP requires reasonable security safeguards and purpose limitation.

## Decision

- **Field and object encryption** (`platform/pii-crypto.js`): AES-256-GCM, a random 96-bit IV
  per value, and an AAD binding the value to its owner and purpose (for example
  `identity.email:<userId>`), so a value copied onto another row does not decrypt.
  Envelope: `0x01 ‖ len(keyId) ‖ keyId ‖ iv ‖ tag ‖ ciphertext`.
- **Keys:** `PII_ENCRYPTION_KEY` (base64, 32 bytes) with `PII_KEY_ID`. Rotation: set a new key
  and id, move the old one to `PII_RETIRED_KEYS` (`id:key`), re-encrypt in the background,
  then drop it. Production refuses to start without a key; development uses a fixed dev key.
  `scripts/gen-secrets.js` makes one. **The key must be backed up: without it the data is
  unreadable.**
- **HMACs stay for uniqueness:** `email_hmac`, `phone_hmac` (`PHONE_HMAC_SECRET`). One account
  per phone number.
- **Every decryption is logged** in `platform.pii_access_log` (subject, kind, purpose, actor,
  reference, time) in the same transaction as the work that needed it. The table is
  append-only (a trigger refuses UPDATE and any DELETE of a row younger than 2 years). Only
  admin and safety can read it. Allowed purposes: `login_alert`, `appeal`, `lawful_request`,
  `grievance`, `verification_review`, `face_match`, `security_notice`, `user_export`.
- **Email:** stored sealed at sign-up and, for older accounts, at their next sign-in. The
  sign-in path never decrypts: the login alert goes to the address just typed.
- **Deletion:** `email_enc`, `phone_enc` and `phone_hmac` are cleared when an account is
  deleted; the account row itself is erased after 30 days as before.

## Consequences

- A database dump alone does not reveal emails, phones or verification images.
- Losing `PII_ENCRYPTION_KEY` loses that data (documented in `gen-secrets.js` and OPERATIONS).
- Tests: `test/platform/pii-crypto.test.js` (round trip, AAD binding, tampering, rotation,
  append-only log, role grants), `test/db/roles.test.js`, `test/db/seed.test.js`.
