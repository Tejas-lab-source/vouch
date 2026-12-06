# ADR 0069: Per-user feature restrictions (Phase 18; Radar is the first consumer)

Status: proposed (Phase 18 Start Plan).

## Context

Today a moderator can only ban a whole account (`safety.bans`) or hide a profile. Radar needs "this person may not use Radar" without removing their account, and the same mechanism should serve later features (for example posting in clubs). Feature flags only switch a feature for groups, not for one person.

## Decision

- **Table `safety.feature_restrictions`** (safety owns it, like bans and warnings): `id`, `user_id`, `feature` (text, check `IN ('radar')` today; widening it later is a migration), `reason` (1 to 500 characters, staff only), `source` (`admin` | `auto`), `created_by` (admin id; null when `source = 'auto'`), `created_at`, `expires_at` (optional), `lifted_at`, `lifted_by`. A partial unique index allows one open restriction per `(user_id, feature)`.
- **Published view `safety.active_feature_restrictions_v`** (`user_id`, `feature`, `expires_at`; only open and not expired rows), readable by `vouch_views`, exactly like `safety.active_bans_v` (ADR 0063). Other modules read the view; none reads the table.
- **Events** (additive, safety emits in the same transaction as the audit entry): `feature.restricted.v1` and `feature.restriction_lifted.v1`. The radar module consumes them to remove the person from Radar at once; any future consumer subscribes the same way.
- **Admin endpoints**, all `auth: admin`, audited in the same transaction (the pattern of bans): `GET /v1/admin/restrictions` (by status, feature, source), `POST /v1/admin/restrictions` (restrict a user), `POST /v1/admin/restrictions/{id}/lift`. Admin panel "Restrictions", from safety's manifest.
- **Auto-restrict.** Two triggers, both `source = 'auto'`, no expiry, and both appear in an admin review queue:
  - **Reports:** `RADAR_AUTORESTRICT_REPORTS` (3) reports with `context = 'radar'` against the same person from distinct reporters within `RADAR_AUTORESTRICT_DAYS` (7). This reuses the existing case flow (reporter standing, burst and linked-reporter checks of the safety cases code), so a brigade of new accounts does not restrict someone.
  - **Anomaly:** the radar module emits `radar.anomaly.v1` (kind `implausible_speed` or `cell_cap_repeated`; no position in the payload); safety creates the restriction (ADR 0071).
- **What the user sees:** `FEATURE_RESTRICTED` (403) with the plain message "Radar isn't available for your account right now. If you think this is a mistake, contact support." It never names reports or who reported. There is no self-service appeal in v1 (question for the owner); an admin lifting it is the path.
- **Retention:** a restriction record is kept for 1 year after it is lifted or expires, then erased, like warnings. It is erased on account deletion unless a legal hold applies (ADR 0036). It is not shown to other users.

## Consequences

- The check happens in two places: `session` start and every `nearby` and `wave` call (through the view, not a cache), so a restriction takes effect within one request, and the consumer removes the live entry within a second.
- Contracts are additive. Tests: restrict → session refused and live entry gone; lift → allowed again; expiry; auto-restrict by reports needs distinct, established reporters; admin actions leave an audit row in the same transaction.
