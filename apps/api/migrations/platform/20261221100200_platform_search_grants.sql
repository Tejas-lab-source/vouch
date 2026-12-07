-- Up Migration
-- Phase 21 (ADR 0092): the search module writes events and deduplicates consumers like every
-- module, reads flags, records its part of account deletions, and logs the audited anomaly
-- detail view in the personal-data access log.
GRANT INSERT ON platform.outbox TO vouch_search;
GRANT USAGE ON SEQUENCE platform.outbox_id_seq TO vouch_search;
GRANT SELECT (id) ON platform.outbox TO vouch_search;
GRANT SELECT, INSERT ON platform.inbox TO vouch_search;
GRANT SELECT ON platform.feature_flags TO vouch_search;
GRANT SELECT, INSERT, UPDATE ON platform.deletion_tasks TO vouch_search;
ALTER TABLE platform.pii_access_log DROP CONSTRAINT pii_access_log_purpose_check;
ALTER TABLE platform.pii_access_log ADD CONSTRAINT pii_access_log_purpose_check
  CHECK (purpose IN ('login_alert', 'appeal', 'lawful_request', 'grievance',
    'verification_review', 'face_match', 'security_notice', 'user_export', 'club_notice',
    'club_review', 'gossip_reveal', 'search_review'));
GRANT INSERT ON platform.pii_access_log TO vouch_search;
GRANT USAGE ON SEQUENCE platform.pii_access_log_id_seq TO vouch_search;

-- Down Migration
-- The log is append-only: rows with the new purpose stay, so the old check is not validated.
ALTER TABLE platform.pii_access_log DROP CONSTRAINT pii_access_log_purpose_check;
ALTER TABLE platform.pii_access_log ADD CONSTRAINT pii_access_log_purpose_check
  CHECK (purpose IN ('login_alert', 'appeal', 'lawful_request', 'grievance',
    'verification_review', 'face_match', 'security_notice', 'user_export', 'club_notice',
    'club_review', 'gossip_reveal')) NOT VALID;
REVOKE USAGE ON SEQUENCE platform.pii_access_log_id_seq FROM vouch_search;
REVOKE INSERT ON platform.pii_access_log FROM vouch_search;
REVOKE SELECT, INSERT, UPDATE ON platform.deletion_tasks FROM vouch_search;
REVOKE SELECT ON platform.feature_flags FROM vouch_search;
REVOKE SELECT, INSERT ON platform.inbox FROM vouch_search;
REVOKE SELECT (id) ON platform.outbox FROM vouch_search;
REVOKE USAGE ON SEQUENCE platform.outbox_id_seq FROM vouch_search;
REVOKE INSERT ON platform.outbox FROM vouch_search;
