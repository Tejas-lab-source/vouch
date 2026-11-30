# 0036 — Lawful requests and legal hold

- Status: Accepted (owner, Phase 15A section 9, answer 5)
- Phase: 15A, Stage 5

## Context

Police, courts and agencies can lawfully demand an account's data (for example under the
BNSS 2023, the IT Act and the IT Rules 2021; lawyer to confirm). The disclosure must:

- cover only the account and scope asked for
- be approved by two people
- be recorded permanently
- not be possible to quietly repeat or edit

The data must also be preserved while the request is handled, even if the student deletes
the account.

## Decision

The tool is for admins only, in the admin module. Contact data is decrypted by identity and
logged.

1. **Record.** An admin records the authority, their reference, the legal basis and the scope
   (`account`, `contact`, `profile`, `activity`, `moderation`).
   - This needs `LAWFUL_EXPORT_APPROVERS` (2) active admins. With fewer it is refused
     (`LAWFUL_APPROVERS_UNAVAILABLE`), and the runbook's manual path with the lawyer applies.
   - A **legal hold** is placed at once.
2. **Decide.** A different admin decides. The requester cannot (FORBIDDEN), and each admin
   decides once.
   - One rejection rejects the request and releases the hold.
   - `approvers − 1` approvals from others approve it.
3. **Disclose.** Approval builds the package:
   - only the requested scope, each part carrying the watermark (request id, authority and
     reference, approvers, generation time, expiry, "confidential")
   - sealed with the PII key in `admin.lawful_packages` for `LAWFUL_EXPORT_TTL_HOURS` (24 h)
   - recorded in `admin.lawful_disclosures`. That table is append-only: the role has no
     UPDATE or DELETE grant, and a trigger refuses them even to the owner. The record keeps
     the watermark and the package's SHA-256.
4. **Download.** Admins only, until expiry. Each download is audited.
5. **Close.** Closing releases the hold.

Every step is audited: `lawful.requested`, `.approved`, `.rejected`, `.disclosed`,
`.downloaded` and `.closed`.

**Legal hold** (`identity.legal_holds`):

- A held account that is deleted is signed out and hidden at once, and its erasure waits.
- Releasing the last hold emits `user.deleted.v1`.
- Retained contact data and face templates are not purged while held.

**Contact data after deletion** moves, sealed, to `identity.retained_contacts` for
`LEGAL_RETENTION_DAYS` (180, IT Rules 2021 rule 3(1)(h); lawyer to confirm), so a request
received after deletion can still be answered.

## Consequences

- A request about someone deletes nothing. The cost is keeping data the student asked to
  erase, for the length of the hold. The privacy notice `2026-12-draft` says so.
- Two admins are needed. With one admin the tool refuses, by design.
- Tests: `test/modules/phase15a/legal.integration.test.js` (refusal with one admin, the
  requester cannot approve, the watermarked package, its expiry and purge, the disclosure
  record kept, a deleted account deferred then erased on close, rejection releases the hold)
  and `test/db/roles.test.js` (append-only).
