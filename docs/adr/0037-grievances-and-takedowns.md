# 0037 — Grievances and takedowns

- Status: Accepted (owner, Phase 15A section 9, answer 1)
- Phase: 15A, Stage 5

## Context

The IT Rules require:

- a grievance mechanism open to anyone, not only users
- acknowledgement within 24 hours and resolution within 7 days (owner's values)
- action on intimate images within 2 hours, and on a takedown order within 3 hours (owner's
  values; IT Amendment Rules 2026, lawyer to confirm)
- urgent complaints within 36 hours

The DPDP Act asks for a grievance officer.

## Decision

**The form.** `POST /v1/public/grievances` needs no account. It is on the web at `/grievance`;
the apps open it, and it is linked from victim help and the privacy notice.

- Protection: Turnstile, 10 per IP an hour, and 5 per address a day.
- Kinds and deadlines:

| Kind                              | Deadline                          |
| --------------------------------- | --------------------------------- |
| `intimate_image`, `impersonation` | `NCII_ACTION_HOURS` (2 h)         |
| `takedown_order`                  | `TAKEDOWN_ORDER_HOURS` (3 h)      |
| `urgent`                          | `URGENT_COMPLAINT_HOURS` (36 h)   |
| `privacy`, `account`, `other`     | `GRIEVANCE_RESOLVE_DAYS` (7 days) |

**Handling.**

- The complainant's email is stored sealed, opened only to reply, and every opening is
  logged with purpose `grievance`.
- The acknowledgement (with a `G-XXXXXXXX` reference) is emailed at once. A failure is
  retried every 5 minutes.
- An intimate-image or impersonation complaint naming a Vouch profile (a link or id) becomes
  a report from the system (`via: public_form`). "Disable first" applies at once (ADR 0033).
- Admins, as grievance officer, work the queue (earliest deadline first). Resolving or
  rejecting emails the outcome, with the right to complain to the Data Protection Board.
- The gauge `vouch_grievances_overdue` exists. Grievances are deleted a year after closure.

## Consequences

- Takedown orders arrive by email or this form. A court order itself still needs a person,
  per the runbook.
- Tests: `legal.integration.test.js` (acknowledgement email, a sealed address, the 2-hour
  deadline, disabled at once via the report, the officer's resolution email and its access
  log, the 3-hour takedown deadline, the per-address limit).
