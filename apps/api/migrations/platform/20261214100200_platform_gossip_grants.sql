-- Up Migration
-- Phase 19 (ADR 0072): the gossip module writes events and deduplicates consumers like every
-- module, reads flags, records its part of account deletions and the audited author reveal
-- (platform.pii_access_log). The consistency job reads its user-id columns (ids only).
GRANT INSERT ON platform.outbox TO vouch_gossip;
GRANT USAGE ON SEQUENCE platform.outbox_id_seq TO vouch_gossip;
GRANT SELECT (id) ON platform.outbox TO vouch_gossip;
GRANT SELECT, INSERT ON platform.inbox TO vouch_gossip;
GRANT SELECT ON platform.feature_flags TO vouch_gossip;
GRANT SELECT, INSERT, UPDATE ON platform.deletion_tasks TO vouch_gossip;
ALTER TABLE platform.pii_access_log DROP CONSTRAINT pii_access_log_purpose_check;
ALTER TABLE platform.pii_access_log ADD CONSTRAINT pii_access_log_purpose_check
  CHECK (purpose IN ('login_alert', 'appeal', 'lawful_request', 'grievance',
    'verification_review', 'face_match', 'security_notice', 'user_export', 'club_notice',
    'club_review', 'gossip_reveal'));
GRANT INSERT ON platform.pii_access_log TO vouch_gossip;
GRANT USAGE ON SEQUENCE platform.pii_access_log_id_seq TO vouch_gossip;
GRANT USAGE ON SCHEMA gossip TO vouch_platform;
GRANT SELECT (user_id) ON gossip.reactions TO vouch_platform;
GRANT SELECT (user_id) ON gossip.settings TO vouch_platform;
GRANT SELECT (reporter_id) ON gossip.reports TO vouch_platform;

-- Down Migration
-- The log is append-only: rows with the new purpose stay, so the old check is not validated.
ALTER TABLE platform.pii_access_log DROP CONSTRAINT pii_access_log_purpose_check;
ALTER TABLE platform.pii_access_log ADD CONSTRAINT pii_access_log_purpose_check
  CHECK (purpose IN ('login_alert', 'appeal', 'lawful_request', 'grievance',
    'verification_review', 'face_match', 'security_notice', 'user_export', 'club_notice',
    'club_review')) NOT VALID;
REVOKE SELECT (reporter_id) ON gossip.reports FROM vouch_platform;
REVOKE SELECT (user_id) ON gossip.settings FROM vouch_platform;
REVOKE SELECT (user_id) ON gossip.reactions FROM vouch_platform;
REVOKE USAGE ON SCHEMA gossip FROM vouch_platform;
REVOKE USAGE ON SEQUENCE platform.pii_access_log_id_seq FROM vouch_gossip;
REVOKE INSERT ON platform.pii_access_log FROM vouch_gossip;
REVOKE SELECT, INSERT, UPDATE ON platform.deletion_tasks FROM vouch_gossip;
REVOKE SELECT ON platform.feature_flags FROM vouch_gossip;
REVOKE SELECT, INSERT ON platform.inbox FROM vouch_gossip;
REVOKE SELECT (id) ON platform.outbox FROM vouch_gossip;
REVOKE USAGE ON SEQUENCE platform.outbox_id_seq FROM vouch_gossip;
REVOKE INSERT ON platform.outbox FROM vouch_gossip;
