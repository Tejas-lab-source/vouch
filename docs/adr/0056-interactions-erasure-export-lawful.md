# 0056 — Erasure, export and lawful scope for interactions

- Status: Accepted (Phase 16, Stage 3)

## Decision

- **Erasure.** Discovery subscribes to `user.deleted.v1`. Its consumer deletes every row where
  the person is the actor **or** the target, in both `interactions` and `interactions_held`,
  and the platform records the module's erasure in `deletion_tasks` like every other module
  (so the "overdue deletions" check covers it). A person under a legal hold is not erased
  until the hold ends (ADR 0036); the maintenance job meanwhile keeps their rows past the
  normal retention.
- **Export (DPDP).** `GET /v1/me/export` gains `discovery`: the person's **own** rows (as the
  actor), newest first, capped at 20,000, with the other person as a public id and the kind by
  name, plus counts by kind. Rows where they were only the target are not theirs and are not
  included. Never an internal id (a test).
- **Lawful requests.** The `activity` scope returns **counts by kind** only: the package
  removes the rows (who a person looked at, passed or liked is not within "activity"). Nobody
  on staff can see interaction rows anywhere: there is no admin panel, and the tables are
  readable only by the module's role (the platform role reads user-id columns for the
  consistency check).
- **Reports are never taste signals.** No consumer reads `report.created.v1` and the table has
  no kind for it.

## Consequences

- Deleting a popular person deletes rows about them from other people's logs. That is the
  point; it can only lose learning data, never anything a student sees.
