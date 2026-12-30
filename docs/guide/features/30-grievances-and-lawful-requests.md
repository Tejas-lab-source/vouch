# Feature 30 · Grievances and lawful requests

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Two legal tools. A **grievance** is a complaint from anyone, even without an account: for
example "someone posted my private photo" or a takedown order. There is a public form, and each
kind has a legal deadline. A **lawful request** is a request from police or a court for data
about a user. Staff record it, two different admins must agree, and only then is a sealed data
package made, which expires after 24 hours.

## 2. Status and flag

**Status: Working.** No flag. Code defaults (`packages/contracts/src/env.js` and
`apps/api/src/modules/safety/adapters/wiring.js`):

| Setting                   | Default                                      |
| ------------------------- | -------------------------------------------- |
| `GRIEVANCE_ACK_HOURS`     | 24 (time to send the "we received it" email) |
| `NCII_ACTION_HOURS`       | 2 (intimate images and impersonation)        |
| `TAKEDOWN_ORDER_HOURS`    | 3                                            |
| `URGENT_COMPLAINT_HOURS`  | 36                                           |
| `GRIEVANCE_RESOLVE_DAYS`  | 7 (everything else)                          |
| `LAWFUL_EXPORT_APPROVERS` | 2 admins                                     |
| `LAWFUL_EXPORT_TTL_HOURS` | 24 (the package then expires)                |

## 3. What the user sees

1. Anyone opens the grievance page (`GrievancePage`), picks a kind (intimate image,
   impersonation, takedown order, urgent, privacy, account, other), writes their email, an
   optional profile link and a description, and passes a **Turnstile** check (a "are you human"
   test from Cloudflare).
2. They get a reference like `G-7KQ2M9XA` and an email saying it was received, with the deadline.
   For intimate images, it also says not to reply with images, and gives emergency numbers (112,
   1930).
3. When staff resolve it, an email tells them the outcome.
4. Lawful requests have no user screen. Staff use the admin app.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant C as Complainant (no account)
  participant A as API safety
  participant T as Turnstile
  participant P as Postgres
  participant E as Email (Resend)
  participant S as Staff
  C->>A: POST /v1/public/grievances {kind, email, description, token}
  A->>A: IP and email rate limits
  A->>T: verify token
  A->>P: insert grievance (email sealed, due dates)
  alt intimate image or impersonation naming a profile
    A->>P: system report → disable first
  end
  A-->>C: reference G-…
  A->>E: acknowledgement (retried by the tick)
  S->>A: POST /v1/admin/grievances/{id}/resolution
  A->>E: outcome email
```

## 5. Full code flow

**Grievances** (`apps/api/src/modules/safety/application/grievances.js`):

1. `apps/web/src/pages/grievance/GrievancePage.jsx` → `useGrievance`
   (`packages/features-core/src/safety/index.js`) → `POST /v1/public/grievances` (a public
   route).
2. `safety.submitGrievance`:
   - Rate limit `safety:grievance:ip:{ip}` (10 an hour).
   - `identity.verifyCaptcha` checks the Turnstile token. A failure → `CAPTCHA_FAILED`.
   - Rate limit per email (5 a day) using a hash of the email, never the email itself.
   - Insert into `safety.grievances`. The email is stored **sealed** (`pii.seal`, encrypted with a
     key only the server has) and opened only to reply, with each opening logged.
   - `grievanceDueAt` sets the deadline by kind.
   - Intimate images or impersonation that name a profile also file a **system report**
     (`fileReport` with `via: public_form`), so "disable first" applies at once
     ([feature 27](27-reports-and-warnings.md)).
3. **Tick:** the safety SLA job (`safety.slaTick`, every 5 minutes) also calls `grievances.tick`,
   which retries unsent acknowledgements (`notify` → email) and updates the overdue gauges.
4. **Staff:** `GET /v1/admin/grievances` → `listGrievances`, and
   `POST /v1/admin/grievances/{id}/resolution` → `resolveGrievance` (audited, then an outcome
   email).

**Lawful requests** (`apps/api/src/modules/admin/application/lawful.js`, admin only):

5. `POST /v1/admin/lawful-requests` records the authority, reference and scope. It **places a
   legal hold** at once (`identity.placeLegalHold` → `placeHold` in
   `apps/api/src/modules/identity/application/legal.js`), so
   nothing is erased even if the user deletes their account
   ([feature 29](29-account-deletion-and-export.md)). With fewer than 2 active admins it is
   refused (`LAWFUL_APPROVERS_UNAVAILABLE`), and the manual runbook applies.
6. `POST /v1/admin/lawful-requests/{id}/decision`: a **different** admin decides. The requester
   cannot approve their own request (`FORBIDDEN`). One rejection rejects it and releases the hold.
   Approvals from `approvers - 1` other admins approve it.
7. **Approval** builds the package with only the requested scope: personal data from
   `identity.personalDataOf` (the same `collectPersonalData` as the user export) and, if asked,
   contact details from `identity.contactsForLawfulRequest` → `contactsFor` (decrypted and logged
   in `platform.pii_access_log`). It is watermarked ("Confidential: for the named authority only"),
   sealed into `admin.lawful_packages` and expires after 24 hours. A disclosure record is added to
   `admin.lawful_disclosures` (append-only).
8. `GET /v1/admin/lawful-requests/{id}/package` downloads it (audited `lawful.downloaded`). After
   expiry → `NOT_FOUND` "No package: the request is not approved, or the package has expired.".
9. `POST /v1/admin/lawful-requests/{id}/close` closes it. Releasing the last hold on a deleted
   account starts the deferred erasure (`identity.releaseLegalHold` → `releaseHold` emits
   `user.deleted.v1`).

## 6. Data flow with fake examples

```json
{
  "kind": "impersonation",
  "email": "complainant@example.com",
  "name": "A. Student",
  "target": "https://vouch.example/u/p-9f…",
  "description": "This profile uses my photos.",
  "turnstileToken": "fake-turnstile-token"
}
```

Answer: `{ "reference": "G-7KQ2M9XA", "acknowledged": true, "resolveDueAt": "…" }` (the deadline is 2 hours later for
this kind).

## 7. Tables and Redis keys

`safety.grievances`, `safety.reports` (system reports), `identity.legal_holds`,
`identity.retained_contacts`, `admin.lawful_requests`, `admin.lawful_approvals`,
`admin.lawful_packages`, `admin.lawful_disclosures`, `platform.pii_access_log` and
`admin.audit_log`. Redis: `safety:grievance:ip:{ip}` and `safety:grievance:email:{hash}`.

## 8. External services

Cloudflare Turnstile (bot check) and Resend (emails).

## 9. Security checks and limits

- The public form has a bot check and IP and email limits.
- Complainant emails are encrypted and opened only to reply, with logging.
- Lawful requests need two different admins, place a hold at once, and include only the
  requested scope.
- Packages are watermarked, sealed and expire in 24 hours. Every step is audited.

## 10. What can go wrong

| Problem                        | Code                           | User sees                               |
| ------------------------------ | ------------------------------ | --------------------------------------- |
| Bot check fails                | `CAPTCHA_FAILED`               | "The security check failed. Try again." |
| Too many complaints            | `RATE_LIMITED`                 | "Try again later"                       |
| Not enough admins              | `LAWFUL_APPROVERS_UNAVAILABLE` | (admin) use the manual runbook          |
| Requester approves own request | `FORBIDDEN`                    | (admin) another admin must decide       |
| Package expired                | `NOT_FOUND`                    | (admin) "No package: …"                 |

## 11. Tests that cover it

- `apps/api/test/modules/phase15a/legal.integration.test.js`,
  `apps/api/test/modules/phase15a/hardening.integration.test.js` and
  `apps/api/test/modules/phase15a/safety-rules.test.js`.
- `apps/api/test/modules/phase10/admin.integration.test.js`.

## 12. Summary

1. Anyone can file a grievance on a public form with a bot check.
2. Each kind has a legal deadline, and serious kinds disable content first.
3. Emails are sealed and replies are tracked by a 5-minute job.
4. Lawful requests place a hold and need two different admins.
5. The data package is scoped, watermarked, sealed and expires in 24 hours.
