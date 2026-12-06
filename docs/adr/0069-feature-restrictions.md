# ADR 0069: Per-user feature restrictions (Phase 18; Radar is the first consumer)

Status: accepted (owner, 2026-12-06, "Approved: start Phase 18" with the changes listed under "Owner changes").

## Context

Today a moderator can only ban a whole account (`safety.bans`) or hide a profile. Radar needs "this person may not use Radar" without removing their account, and the same mechanism should serve later features (for example posting in clubs). Feature flags only switch a feature for groups, not for one person.

## Decision

- **Table `safety.feature_restrictions`** (safety owns it, like bans and warnings): `id`, `user_id`, `feature` (text, check `IN ('radar')` today; widening it later is a migration), `reason` (1 to 500 characters, staff only), `source` (`admin` | `auto`), `created_by` (admin id; null when `source = 'auto'`), `created_at`, `expires_at` (optional), `lifted_at`, `lifted_by`. A partial unique index allows one open restriction per `(user_id, feature)`.
- **Published view `safety.active_feature_restrictions_v`** (`user_id`, `feature`, `expires_at`; only open and not expired rows), readable by `vouch_views`, exactly like `safety.active_bans_v` (ADR 0063). Other modules read the view; none reads the table.
- **Events** (additive, safety emits in the same transaction as the audit entry): `feature.restricted.v1` and `feature.restriction_lifted.v1`. The radar module consumes them to remove the person from Radar at once; any future consumer subscribes the same way.
- **Admin endpoints**, all `auth: admin`, audited in the same transaction (the pattern of bans): `GET /v1/admin/restrictions` (by status, feature, source), `POST /v1/admin/restrictions` (restrict a user), `POST /v1/admin/restrictions/{id}/lift`. Admin panel "Restrictions", from safety's manifest.
- **Auto-restrict.** Two triggers, both `source = 'auto'`, no expiry, and both appear in an admin review queue:
  - **Reports, weighted by reporter standing:** `RADAR_AUTORESTRICT_REPORTS` (3) **weighted** distinct reporters within `RADAR_AUTORESTRICT_DAYS` (7), counting reports with `context = 'radar'` against the same person. Each reporter counts once, with a weight from their `safety.reporter_standing` (a normal reporter 1; a reporter with the existing "limited" or false-report standing 0; a new account under `REPORTER_MIN_ACCOUNT_DAYS` 0; reporters linked to each other in the existing burst check count together as one). The weights are computed by the same function the case flow uses for the profile auto-hide, so low-standing or coordinated reporters cannot remove someone. The sum must reach 3.
  - **Anomaly:** the radar module emits `radar.anomaly.v1` (kind `implausible_speed`; no position in the payload) after **3 discarded pings in 24 hours**; safety creates the restriction (ADR 0071). Hitting the cell cap alone never restricts.
- **Review queue.** Every automatic restriction is also a row in the admin queue `GET /v1/admin/restrictions?review=pending`, with the reports attached (`safety.feature_restriction_reports (restriction_id, report_id)`) or the anomaly kind and count. The moderator **keeps** (`POST /v1/admin/restrictions/{id}/review` with `keep`, stamping `reviewed_at` and `reviewed_by`) or **lifts** it. The table gains `reviewed_at`, `reviewed_by`. An automatic restriction stays in force until a moderator decides.
- **What the user sees:** `FEATURE_RESTRICTED` (403) with the plain message "Radar isn't available for your account right now. If you think this is a mistake, contact support." It never names reports or who reported. There is no self-service appeal in v1 (question for the owner); an admin lifting it is the path.
- **Retention:** a restriction record is kept for 1 year after it is lifted or expires, then erased, like warnings. It is erased on account deletion unless a legal hold applies (ADR 0036). It is not shown to other users.

## Consequences

- The check happens in two places: `session` start and every `nearby` and `wave` call (through the view, not a cache), so a restriction takes effect within one request, and the consumer removes the live entry within a second.
- Contracts are additive. Tests: restrict → session refused and live entry gone; lift → allowed again; expiry; auto-restrict by reports needs distinct, established reporters; admin actions leave an audit row in the same transaction.

## As built (Stage 6)

Status: accepted; where the built code differs from the text above.

- **Restrictions:** `safety.feature_restrictions` (one open row per person and feature); trigger `admin`, `reports` or `anomaly`; `review` is `not_needed`, `pending`, `kept` or `lifted`.
- **Roles:** moderators can list, read, review (keep) and lift; **only admins can create**. HTTP role-matrix tests cover each route.
- **Weighted radar reports** (`safety.reporter_standing`): a reporter with one wrongful report counts 0.5, two or more count 0, a limited or ineligible reporter counts 0, and one person counts once. When the weighted sum reaches `RADAR_AUTORESTRICT_REPORTS` (3) inside `RADAR_AUTORESTRICT_DAYS` (7), safety creates an automatic restriction and queues it for review. A burst detector (accounts made together) never restricts. The restriction does not hide the profile.
- **Admin console:** panels _Radar restrictions to review_ (moderator and admin; the weighted reports and the discarded-ping count are in the detail view, **staff only**) and _Feature restrictions_ (admin). Radar reports appear in the normal report queue with context `radar`. `radar.v1` is listed in the Flags panel even before it is stored (off).
- **What the person sees:** one generic `FEATURE_RESTRICTED` message with a support contact, on every Radar route, the same for an admin and an automatic restriction.
