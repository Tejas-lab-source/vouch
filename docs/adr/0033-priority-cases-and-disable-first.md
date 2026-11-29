# 0033 — Priority cases and "disable first"

- Status: Accepted (owner, Phase 15A section 9, answer 1)
- Phase: 15A, Stage 4. The public grievance and takedown form: Stage 5 (ADR 0036).

## Context

The IT Amendment Rules 2026 (lawyer to confirm) expect intimate images shared without
consent to come down within 2 hours. A takedown order has 3 hours, and an urgent complaint
36 hours. The owner chose **disable first, review after** for `intimate_image`. Nobody is in
the loop for the disable; a moderator reviews it afterwards and can restore. `impersonation`
is handled the same way. A `fake_profile` report that says "these are my photos" counts as
impersonation.

## Decision

### Categories and priority

`ReportCategory` has 13 values. A report keeps its Phase 10 `reason` too (the nearest old
value), so older clients and the summary stay valid.

| Priority   | Categories                                                  | Deadline                       | Alerts                                                              |
| ---------- | ----------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------- |
| `ncii`     | `intimate_image`, `impersonation`                           | `NCII_ACTION_HOURS` (2 h)      | once at `NCII_ALERT_HOURS` (1 h) while not disabled or not reviewed |
| `urgent`   | `suspected_minor` (`underage`)                              | the profile is hidden at once  | as `priority`                                                       |
| `priority` | `threat`, `blackmail_extortion`, `sexual_content`, `nudity` | `PRIORITY_REVIEW_HOURS` (24 h) | at `PRIORITY_ALERT_HOURS` (12 and 20 h) until reviewed              |
| `standard` | the rest                                                    | —                              | —                                                                   |

The owner's change: the 12 and 20 h alerts no longer apply to NCII. NCII alerts at 1 h.

There is no separate cases table. Priority, deadline, alerts sent, what was disabled and the
restore all live on `safety.reports` (additive columns). A partial index serves the open
priority queue.

### Disable first

When an NCII report is filed, inside the request and before the reply:

- the profile is hidden with the reason `priority_report`
- the named photos are disabled (`profiles.photos.disabled_at`; never on a card)
- `report.content_disabled.v1` disables the named chat messages (chat stops serving them in
  history, sync and the download)
- `content_disabled_at` is set on the report

A failure is logged and retried by `safety.slaTick` every 5 minutes. A Grafana alert fires if
anything is still not disabled after 10 minutes. `suspected_minor` hides the profile the same
way.

Reports name photos by their position on the card (`photoIndexes`), because cards carry no
photo ids. The server resolves positions to ids at report time.

### Restore and wrongful reports

`restore` (a moderator action) lifts the hide, re-enables the photos and messages, and closes
the report as dismissed. It is audited (`report.restored`) and adds one wrongful report to
the reporter's standing (`safety.reporter_standing`):

- at `FALSE_REPORT_WARN_AFTER` (2) restores, the reporter gets a warning
- at `FALSE_REPORT_LIMIT_AFTER` (3), they get one report a day for 30 days

### Eligible reporters and bursts

Toward the Phase 10 automatic hide, a reporter counts only if:

- their account is older than `REPORTER_MIN_ACCOUNT_DAYS` (3), and
- they are not rate-limited for wrongful reports

When at least `REPORT_BURST_LINKED` (3) reporters of the same person had their accounts
created within `2 × REPORT_BURST_HOURS` of each other, the reports are marked `burst` and do
not hide anyone automatically. `REPORT_INVESTIGATE_REPORTERS` (5) eligible reporters within
`REPORT_INVESTIGATE_DAYS` (30) make a standard case a priority case.

### Alerts

`report.sla_alert.v1` makes notifications email the staff alert address. The email carries
ids, category and hours only. Grafana alerts on `vouch_ncii_cases_overdue` (critical) and
`vouch_ncii_disable_pending`.

## Consequences

- A wrongful NCII report hides someone for up to 2 hours. That is the owner's accepted
  trade-off, limited by eligibility, bursts and the wrongful-report standing.
- The automatic disable has no staff actor, so it is not in the staff audit log. It is
  recorded on the report row (`content_disabled_at`, `via`) and in the outbox event. Every
  staff step afterwards (restore, warn, hide, ban) is audited.
- Tests: `test/modules/phase15a/safety-cases.integration.test.js` (disabled in under a
  minute, restore and audit, impersonation, the 1 h alert sent once, wrongful reports,
  eligibility and bursts) and `test/modules/phase15a/safety-rules.test.js`.
