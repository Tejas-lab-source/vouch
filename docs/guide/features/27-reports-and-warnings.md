# Feature 27 · Reports and warnings

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Any user can **report** a person (from a profile, chat, radar or event) or a piece of content (a
club post or a club). Each report gets a category, a **priority** and sometimes a deadline (an
**SLA**, a promised time for a moderator to act). Serious reports hide content at once, before a
person looks. Moderators then dismiss, warn, hide, ban and so on. A **warning** is a message the
reported person sees in the app.

## 2. Status and flag

**Status: Working.** No flag. Code defaults (`packages/contracts/src/env.js`):

| Setting                                              | Default | Meaning                                        |
| ---------------------------------------------------- | ------- | ---------------------------------------------- |
| `REPORTS_PER_DAY`                                    | 20      | reports one person may file per day            |
| `REPORT_AUTOHIDE_REPORTERS` / `REPORT_AUTOHIDE_DAYS` | 3 / 7   | 3 different people in 7 days hide a profile    |
| `REPORT_INVESTIGATE_REPORTERS` / `_DAYS`             | 5 / 30  | 5 people in 30 days make it a priority case    |
| `REPORTER_MIN_ACCOUNT_DAYS`                          | 3       | younger accounts do not count toward auto-hide |
| `REPORT_BURST_HOURS` / `REPORT_BURST_LINKED`         | 24 / 3  | detects groups reporting together              |
| `FALSE_REPORT_WARN_AFTER` / `_LIMIT_AFTER`           | 2 / 3   | false reports lead to a warning, then a limit  |

## 3. What the user sees

1. On a card or chat, they open the safety menu (`CardSafetyActions`) and choose "Report". The
   report dialog asks for a reason, optional photos (by position), optional chat messages and a
   short note.
2. They get "Thanks, we will look at it". The reported person is not told who reported them.
3. If a moderator warns someone, that person sees a safety notice (`SafetyNotices`) with the reason
   and taps "I understand". They also get a push (`safety.warning`).
4. Club posts and clubs have their own report button ([feature 18](18-club-feed.md)).

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant U as Reporter app
  participant A as API safety
  participant P as Postgres
  participant N as notifications
  participant S as Moderator (admin app)
  participant T as Reported person
  U->>A: POST /v1/reports {targetId, context, reason}
  A->>A: rate limit, evidence snapshot
  A->>P: insert report (category, priority, SLA)
  A->>P: outbox report.created.v1
  A->>A: afterFiled (disable first, investigate, burst)
  A->>A: auto-hide after 3 reporters in 7 days
  P-->>N: report.created.v1 → staff email
  S->>A: POST /v1/admin/reports/{id}/actions {warn}
  A->>P: warning row, user.warned.v1, audit
  P-->>N: user.warned.v1 → push to T
  T->>A: POST /v1/me/warnings/{id}/ack
```

## 5. Full code flow

1. **Click Report:** the dialog in `apps/web/src/features/card-safety/CardSafetyActions.jsx` calls
   `useReport` (`packages/features-core/src/safety/index.js`) → `POST /v1/reports`.
2. **API:** `safety.report` (`apps/api/src/modules/safety/application/moderation.js`):
   - `identity.assertActive`. Rate limit `safety:reports:{uid}`. The limit is lower for someone
     limited for false reports (`cases.flow.reportsPerDayFor`, one a day).
   - Find the target by public id. Reporting yourself → `VALIDATION_FAILED` "You cannot report
     yourself.".
   - `evidenceFor` takes a **snapshot** of the profile card, and for a chat report, the selected
     messages. So the evidence survives if the person edits or deletes later.
3. **File:** `fileReport`:
   - `categoryOf` → the precise category. `priorityOf` (`apps/api/src/modules/safety/domain/reports.js`):
     `ncii` (intimate images, impersonation), `urgent` (a suspected minor), `priority` (threats,
     blackmail, sexual content, nudity, scams) or `standard`. `slaDueAt` sets the deadline.
   - Insert into `safety.reports` and emit **`report.created.v1`**.
   - `cases.flow.afterFiled` (`apps/api/src/modules/safety/application/cases.js`): `ncii` and
     `urgent` reports disable the content at once (`disableNow`, "disable first"). Enough people
     in 30 days make it a priority case. Linked groups reporting together are marked as a
     **burst**.
   - Radar reports go to `radarReports.afterRadarReport` (they count toward a radar restriction,
     [feature 23](23-radar.md)). Event reports are reviewed alone.
   - Otherwise, **auto-hide:** `shouldAutoHide` with 3 eligible reporters in 7 days →
     `profiles.hide`.
4. **Content reports:** `POST /v1/reports/content` → `safety.reportContent`
   (`apps/api/src/modules/safety/application/content-reports.js`) for `post` or `club`. Enough
   reporters disable the content pending review.
5. **Chat scanning:** chat's `message.flagged.v1` → `onMessageFlagged` stores the flag (with the 5
   messages before it). Serious rules also file a **system report** ([feature 16](16-chat.md)).
6. **Staff email:** notifications `onReportCreated` emails staff (ids and reason only), and the job
   `safety.slaTick` (every 5 minutes) → `slaTick` emits `report.sla_alert.v1` near a deadline.
7. **Moderator action:** `POST /v1/admin/reports/{id}/actions` → `actOnReport` (`moderation.js`).
   Allowed actions come from `REPORT_ACTIONS`: `dismiss`, `warn`, `hide`, `unhide`, `ban`,
   `restore`, `request_verification` and `remove`. A report that is not open → `CONFLICT`. The
   report is marked reviewed and the action is audited (`report.{action}`). `restore` undoes an
   automatic disable and counts a **wrongful** report against the reporter (`falseReportStep`: a
   warning after 2, a 30-day limit after 3).
8. **Warn:** `warnTarget` → `issueWarning` inserts into `safety.warnings` and emits
   **`user.warned.v1`** → notifications → push template `safety.warning`.
9. **The warned person:** `GET /v1/me/warnings` → `safety.listMyWarnings`, and
   `POST /v1/me/warnings/{id}/ack` → `safety.acknowledgeWarning`. Web: `useWarnings` in
   `apps/web/src/features/safety-notices/SafetyNotices.jsx`.
10. **Retention:** `safety.retentionTick` (`7 4 * * *`). Reports stay for one year after they
    close, even after an account is deleted (the person's id is replaced by `ERASED_PUBLIC_ID`).

## 6. Data flow with fake examples

```json
{
  "targetId": "p-4a…",
  "context": "chat",
  "reason": "harassment",
  "conversationId": "m-2…",
  "messageSeqs": [41, 42],
  "note": "Keeps sending rude messages."
}
```

Answer: `{ "reportId": "r-7…", "status": "open" }`. A moderator sends
`{ "action": "warn", "note": "Please keep chats respectful." }`.

## 7. Tables and Redis keys

`safety.reports` (with the evidence snapshot), `safety.warnings`, `safety.reporter_standing`
(wrongful counts and limits), `safety.chat_flags`, `admin.audit_log`. Redis:
`safety:reports:{uid}` (rate limit).

## 8. External services

Resend for staff emails ([feature 25](25-notifications.md)).

## 9. Security checks and limits

- 20 reports a day, and fewer for people who file false reports.
- Only accounts older than 3 days count toward auto-hide.
- Serious categories hide content first and have deadlines with alerts.
- Evidence is a snapshot, so it cannot be erased by the reported person.
- Every moderator action is audited in the same transaction.
- The reported person is never told who reported them.

## 10. What can go wrong

| Problem                       | Code                | User sees                                  |
| ----------------------------- | ------------------- | ------------------------------------------ |
| Too many reports              | `RATE_LIMITED`      | "Try again later"                          |
| Reporting yourself            | `VALIDATION_FAILED` | "You cannot report yourself."              |
| Target not found              | `NOT_FOUND`         | "Not found"                                |
| Moderator acts twice          | `CONFLICT`          | The admin app shows it was already handled |
| Restore with nothing disabled | `CONFLICT`          | "Nothing was disabled for this report."    |

## 11. Tests that cover it

- `apps/api/test/modules/phase10/safety.integration.test.js`,
  `apps/api/test/modules/phase10/scenario.integration.test.js` and
  `apps/api/test/modules/phase10/admin.integration.test.js`.
- `apps/api/test/modules/phase15a/safety-cases.integration.test.js`.
- `apps/api/test/modules/phase15b/club-posts.integration.test.js` (content reports).

## 12. Summary

1. People and content can be reported, with an evidence snapshot.
2. Each report gets a category, a priority and maybe a deadline.
3. Serious reports disable content first, and 3 reporters hide a profile.
4. Moderators act from the admin app, and each action is audited.
5. Warnings reach the person in the app and by push.
