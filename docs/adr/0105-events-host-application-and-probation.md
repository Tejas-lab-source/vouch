# ADR 0105: Host application, approval and probation (Phase 23)

Status: accepted — pending owner review (written under the Phase 23 single-run approval, 2026-12-07).

## Decision

- **Apply:** Settings → "Become a host". Fields: host type (`student_host` or `verified_organiser`), bio (moderated), categories wanted, acceptance of the Host Agreement with its **version** stored on the application. Organisers add organisation name, contact (encrypted), registration or licence text and an optional document through the existing secure upload pattern (private, never served publicly, deleted per retention).
- **Eligibility (configurable, `EVENTS_*` env):** verified student, face verification passed, phone verified, account age at least 30 days, good standing (no active ban or restriction, no upheld report in the last N days). Ineligible applicants get the generic reason class, not other users' data.
- **Review:** an admin queue (approve, decline with reason, request more info), each decision audited in the same transaction. Approval creates the `hosts` row with the approved categories. `host.approved.v1` is emitted.
- **Host types:** `student_host` hosts low-risk categories, and private-venue events when that flag is on. `verified_organiser` also hosts trips, and only an organiser may use upfront payment.
- **Badges:** "Student Host" and "Verified Organiser" on event cards.
- **Probation:** a host's first 3 events (counted as events that reach a decision, not drafts) always need admin approval, whatever the category.
- **Restriction:** admins and the automatic rules restrict hosting through the Phase 18 mechanism with feature `events_host`. On `feature.restricted.v1` for that feature, the host's upcoming events are cancelled and attendees notified. A host can be re-approved only by lifting the restriction.
