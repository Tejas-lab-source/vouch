-- Up Migration
-- Phase 15B (ADR 0043): the clubs module writes events and deduplicates consumers like every
-- module, reads flags, and records its part of account deletions. The consistency job reads its
-- user-id columns (column-level, ids only).
GRANT INSERT ON platform.outbox TO vouch_clubs;
GRANT USAGE ON SEQUENCE platform.outbox_id_seq TO vouch_clubs;
GRANT SELECT (id) ON platform.outbox TO vouch_clubs;
GRANT SELECT, INSERT ON platform.inbox TO vouch_clubs;
GRANT SELECT ON platform.feature_flags TO vouch_clubs;
GRANT SELECT, INSERT, UPDATE ON platform.deletion_tasks TO vouch_clubs;
GRANT USAGE ON SCHEMA clubs TO vouch_platform;
GRANT SELECT (user_id) ON clubs.guideline_acceptances TO vouch_platform;
GRANT SELECT (user_id) ON clubs.mutes TO vouch_platform;
GRANT SELECT (user_id) ON clubs.interests TO vouch_platform;

-- Down Migration
REVOKE SELECT (user_id) ON clubs.interests FROM vouch_platform;
REVOKE SELECT (user_id) ON clubs.mutes FROM vouch_platform;
REVOKE SELECT (user_id) ON clubs.guideline_acceptances FROM vouch_platform;
REVOKE USAGE ON SCHEMA clubs FROM vouch_platform;
REVOKE SELECT, INSERT, UPDATE ON platform.deletion_tasks FROM vouch_clubs;
REVOKE SELECT ON platform.feature_flags FROM vouch_clubs;
REVOKE SELECT, INSERT ON platform.inbox FROM vouch_clubs;
REVOKE SELECT (id) ON platform.outbox FROM vouch_clubs;
REVOKE USAGE ON SEQUENCE platform.outbox_id_seq FROM vouch_clubs;
REVOKE INSERT ON platform.outbox FROM vouch_clubs;
