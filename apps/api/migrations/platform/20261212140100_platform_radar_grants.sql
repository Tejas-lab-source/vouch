-- Up Migration
-- Phase 18 (ADR 0065): the radar module writes events and deduplicates consumers like every
-- module, reads flags, and records its part of account deletions. The consistency job reads its
-- user-id columns (column-level, ids only).
GRANT INSERT ON platform.outbox TO vouch_radar;
GRANT USAGE ON SEQUENCE platform.outbox_id_seq TO vouch_radar;
GRANT SELECT (id) ON platform.outbox TO vouch_radar;
GRANT SELECT, INSERT ON platform.inbox TO vouch_radar;
GRANT SELECT ON platform.feature_flags TO vouch_radar;
GRANT SELECT, INSERT, UPDATE ON platform.deletion_tasks TO vouch_radar;
GRANT USAGE ON SCHEMA radar TO vouch_platform;
GRANT SELECT (user_id) ON radar.settings TO vouch_platform;
GRANT SELECT (user_id) ON radar.private_zones TO vouch_platform;

-- Down Migration
REVOKE SELECT (user_id) ON radar.private_zones FROM vouch_platform;
REVOKE SELECT (user_id) ON radar.settings FROM vouch_platform;
REVOKE USAGE ON SCHEMA radar FROM vouch_platform;
REVOKE SELECT, INSERT, UPDATE ON platform.deletion_tasks FROM vouch_radar;
REVOKE SELECT ON platform.feature_flags FROM vouch_radar;
REVOKE SELECT, INSERT ON platform.inbox FROM vouch_radar;
REVOKE SELECT (id) ON platform.outbox FROM vouch_radar;
REVOKE USAGE ON SEQUENCE platform.outbox_id_seq FROM vouch_radar;
REVOKE INSERT ON platform.outbox FROM vouch_radar;
