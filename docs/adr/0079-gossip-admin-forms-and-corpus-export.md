# ADR 0079: Gossip admin forms, versioned term edits, and the beta corpus export (Phase 19 follow-up)

Status: accepted — pending owner review (written under the Phase 19 follow-up approval, 2026-12-07).

## Context

Nicknames and blocklist terms could be changed only through the API. Moderation depends on people being able to tune both quickly. The red-team and safe corpora in the tests are written by us; real students will write things we did not think of.

## Decision

**Forms.** Admin panels may declare `forms` (an additive field of the `AdminPanel` contract, default none). The admin app renders them generically: a form is a dialog whose fields are fields of an admin endpoint's body. A `row` form acts on a list row (its id is the `{id}` path parameter and its values start from the row); `idField` names a body field filled with a new UUIDv7, which is the idempotency id of a create and the id of the new version of an edit. After saving, the form shows the audit entry the change wrote, as actions do. Gossip declares: add, rename and per-college switch for nicknames; add and edit for blocklist terms. These stay **admin-only**, like the endpoints (the safer choice: a moderator can already decide posts and restrict authors, but changing what is blocked for everyone is an admin decision).

**Versioned term edit.** `PUT /v1/admin/gossip/blocklist/{id}` ends the old row at the new list version and starts a new row (a new id from the body) at the same version, in one transaction with its audit entry, under the same lock as adds and removes. History stays: `added_version` and `removed_version` say which list a post was checked against. A clash with another active term (same normalised text and category) rolls the whole edit back. A re-scan follows, as for any list change.

**Colleges list.** `GET /v1/admin/gossip/colleges` (id and name only, from `platform.colleges_v`, which the Gossip role can already read) feeds the per-college switch.

**Corpus export.** `GET /v1/admin/gossip/corpus-export` (admin, audited, never cached by us) returns the **text** of posts a person decided on, labelled `safe` (a moderator approved it) or `unsafe` (a moderator rejected or took it down), with the category for unsafe ones, and the **month** only. It carries no author, no post id and no exact time; the order is random so it does not follow the feed. Left out: posts under a legal hold (threats and anything under a lawful request), posts nobody has decided on (no label), and any post where the identity filter still finds a name, number, handle or link (fail closed: if the names cannot be loaded the post is left out). The audit entry records only counts. The admin console downloads it as JSON lines that `scripts/gossip-eval.js --corpus` reads; the file name ends `.local.jsonl`, which is gitignored.

## Consequences

- Moderators still need an admin for list and nickname changes; the admin decides.
- The export is a new place where student text leaves the database. It is admin-only, audited, and the privacy draft says so for the lawyer to review. A student's later takedown request cannot find their text in an exported file, because it has no id; the draft asks the lawyer how to say that.
- Nothing about the export or the forms changes `PRIVACY_NOTICE_VERSION` or the `gossip.v1` flag.
