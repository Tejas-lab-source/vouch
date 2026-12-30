# Feature 07 · Campus

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Some colleges have more than one campus, for example "Sector 62" and "Sector 128". The college always
comes from the verified email (or the approved ID card), so nobody can pick a college. Picking a
campus is a different thing: a student picks it once. After that, changing it needs a request that
a moderator approves. The campus is shown as a chip in the top bar, for example
"FakeTech · Sector 62".

## 2. Status and flag

**Status: Built but switched off by default.** The flag is `college_hub.v1`, and its code default
is `COLLEGE_HUB_ENABLED` = `false` (`collegeHubOn` in
`apps/api/src/modules/identity/adapters/wiring.js`). With the flag off, the four campus use cases
answer `FEATURE_DISABLED`. All four are on the student-only list, so a face account without an
approved ID gets `STUDENT_VERIFICATION_REQUIRED` ([feature 05](05-student-status-and-graduation.md)).
I cannot see the production Admin flags; this is the code default only.

**Partly built:** the admin API for campus requests exists, but the admin app has no screen for it.
See [08-known-issues](../08-known-issues.md).

## 3. What the user sees

1. A student of a college with several campuses signs in. A dialog asks "Which campus are you
   at?". They can pick one, or press "Later".
2. The top bar shows the college chip (`CollegeChip`).
3. Later, in Settings → Campus (`CampusSetting`), they can ask to move to another campus and give
   a reason. While the request is pending, they can cancel it.
4. When a moderator approves it, the chip shows the new campus.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  actor S as Student
  participant W as Web (CampusGate)
  participant A as API identity
  participant P as Postgres
  actor M as Moderator (API only)
  W->>A: GET /v1/me/campus
  A-->>W: needsCampus true, list of campuses
  S->>W: picks Sector 62
  W->>A: PUT /v1/me/campus
  A->>P: set campus_id only if it is still empty
  S->>W: asks to move to Sector 128
  W->>A: POST /v1/me/campus/change-requests
  A->>P: insert campus_change_requests (pending)
  M->>A: POST /v1/admin/campus-requests/{id}/decision
  A->>P: decide, set campus, audit row
```

## 5. Full code flow

1. **Web:** `apps/web/src/features/campus/CampusGate.jsx` → `CampusGate` uses `useMyCampus`
   (`packages/features-core/src/college/index.js`). That calls `getMyCampus`
   (`GET /v1/me/campus`). The dialog shows only when `needsCampus` is true, the user has not
   pressed "Later", and the page is not under `/college`.
2. **API:** `apps/api/src/modules/identity/application/campus.js` → `makeCampus` →
   `getMyCampus`. First `gate(ctx)` loads the user and checks `collegeHubOn` (else
   `FEATURE_DISABLED`). Then `mine(userId)` → `contextIn` reads the user's college and its
   campuses (`stores.campus.contextOf`, `campusesOf`). `resolveCampus`
   (`apps/api/src/modules/identity/domain/campus.js`) picks the stored campus, or the only one of a
   one-campus college. `needsCampus` is true only when there are several campuses and none is
   chosen. `campusLabel` makes the chip text. It also adds any pending request.
3. **Pick:** `CampusPicker` → `useMyCampus` mutation `set` → `setMyCampus` (`PUT /v1/me/campus`)
   → use case `identity.setMyCampus`:
   - `CONFLICT` "Your campus is already set. Ask for a change instead." if one is chosen.
   - `VALIDATION_FAILED` "Pick a campus of your college." for a campus of another college.
   - `stores.campus.setIfUnset` writes `identity.users.campus_id` only if it is still empty. This
     stops two quick clicks from both winning.
4. **Ask to change:** `CampusSetting` → `requestCampusChange`
   (`POST /v1/me/campus/change-requests`) → `identity.requestCampusChange`:
   - Rate limit `identity:campus:user:{userId}`: 5 a day.
   - The new campus must belong to the college and differ from the current one.
   - Only one pending request is allowed (`CONFLICT`).
   - At most `CAMPUS_REQUESTS_PER_MONTH` (3) in 30 days (`RATE_LIMITED`).
   - `insertRequest` adds a row to `identity.campus_change_requests` with status `pending`.
5. **Cancel:** `DELETE /v1/me/campus/change-requests` → `identity.cancelCampusChange` →
   `stores.campus.cancelPending`.
6. **Moderator:** `GET /v1/admin/campus-requests` → admin `listCampusRequests`
   (`apps/api/src/modules/admin/application/admin.js`, role `moderator`) →
   `identity.campusAdmin.listRequests`. `POST /v1/admin/campus-requests/{id}/decision` →
   `decideCampusRequest` → `decideRequest` (in `campus.js`): locks the row, refuses a decided
   request, saves the decision and note, sets the new campus on approval, and writes an audit row
   with `recordAudit` (`identity.campus_request_approved` or `_rejected`) in the same transaction.
7. Other modules read the campus when they need it (the College Hub, clubs and Radar; see
   features 19, 20 and 23).

## 6. Data flow with fake examples

`GET /v1/me/campus`, the answer:

```json
{
  "cluster": { "id": "c1…", "name": "Noida" },
  "college": { "id": "k1…", "name": "Fake Institute of Technology", "shortName": "FakeTech" },
  "campus": null,
  "campuses": [
    { "id": "p1…", "name": "Sector 62", "slug": "sector-62" },
    { "id": "p2…", "name": "Sector 128", "slug": "sector-128" }
  ],
  "needsCampus": true,
  "label": "FakeTech",
  "pendingRequest": null
}
```

`POST /v1/me/campus/change-requests` with
`{ "campusId": "p2…", "reason": "I moved hostels" }`.

## 7. Tables and Redis keys

`identity.users.campus_id`, `identity.campus_change_requests`, `platform.campuses`,
`platform.campus_clusters`, `admin.audit_log` (written by the admin module from the `audit.recorded.v1` event), and Redis
`platform:rl:identity:campus:user:*`.

## 8. External services

None.

## 9. Security checks and limits

- The college can never be chosen. Only the campus inside it can.
- The first choice is "set only if empty". Every change after that needs a moderator.
- A student can have only one pending request, at most 3 in 30 days and 5 tries a day.
- Every decision is audited in the same transaction.

## 10. What can go wrong

| Problem                | Code                            | User sees                                                     |
| ---------------------- | ------------------------------- | ------------------------------------------------------------- |
| Flag off               | `FEATURE_DISABLED`              | No chip and no dialog                                         |
| Not a verified student | `STUDENT_VERIFICATION_REQUIRED` | The upload-ID prompt                                          |
| Campus already set     | `CONFLICT`                      | "Your campus is already set. Ask for a change instead."       |
| Pending request exists | `CONFLICT`                      | "You already have a pending request."                         |
| Too many requests      | `RATE_LIMITED`                  | "You have asked to change campus too often. Try again later." |

## 11. Tests that cover it

- `apps/api/test/modules/phase26/campus.test.js` (`resolveCampus`, `campusLabel`).
- `apps/api/test/modules/phase26/campus.integration.test.js`.

## 12. Summary

1. The college comes from verification, and the campus is picked once.
2. `resolveCampus` picks the stored campus or the only campus.
3. A change is a request that a moderator approves, and it is audited.
4. Limits: one pending request, 3 a month, 5 a day.
5. It is off by default behind `college_hub.v1`, and the admin app has no screen for it yet.
