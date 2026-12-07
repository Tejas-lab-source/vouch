-- Up Migration
-- Phase 23 (ADRs 0107, 0112): events writes domain events and deduplicates consumers like every
-- module, reads flags, records its part of account deletions, and logs staff reads of private
-- venue access in the personal-data access log.
GRANT INSERT ON platform.outbox TO vouch_events;
GRANT USAGE ON SEQUENCE platform.outbox_id_seq TO vouch_events;
GRANT SELECT (id) ON platform.outbox TO vouch_events;
GRANT SELECT, INSERT ON platform.inbox TO vouch_events;
GRANT SELECT ON platform.feature_flags TO vouch_events;
GRANT SELECT, INSERT, UPDATE ON platform.deletion_tasks TO vouch_events;
ALTER TABLE platform.pii_access_log DROP CONSTRAINT pii_access_log_purpose_check;
ALTER TABLE platform.pii_access_log ADD CONSTRAINT pii_access_log_purpose_check
  CHECK (purpose IN ('login_alert', 'appeal', 'lawful_request', 'grievance',
    'verification_review', 'face_match', 'security_notice', 'user_export', 'club_notice',
    'club_review', 'gossip_reveal', 'search_review', 'event_host_review', 'event_address_access'));
GRANT INSERT ON platform.pii_access_log TO vouch_events;
GRANT USAGE ON SEQUENCE platform.pii_access_log_id_seq TO vouch_events;

-- Down Migration
-- The log is append-only: rows with the new purposes stay, so the old check is not validated.
ALTER TABLE platform.pii_access_log DROP CONSTRAINT pii_access_log_purpose_check;
ALTER TABLE platform.pii_access_log ADD CONSTRAINT pii_access_log_purpose_check
  CHECK (purpose IN ('login_alert', 'appeal', 'lawful_request', 'grievance',
    'verification_review', 'face_match', 'security_notice', 'user_export', 'club_notice',
    'club_review', 'gossip_reveal', 'search_review')) NOT VALID;
REVOKE USAGE ON SEQUENCE platform.pii_access_log_id_seq FROM vouch_events;
REVOKE INSERT ON platform.pii_access_log FROM vouch_events;
REVOKE SELECT, INSERT, UPDATE ON platform.deletion_tasks FROM vouch_events;
REVOKE SELECT ON platform.feature_flags FROM vouch_events;
REVOKE SELECT, INSERT ON platform.inbox FROM vouch_events;
REVOKE SELECT (id) ON platform.outbox FROM vouch_events;
REVOKE USAGE ON SEQUENCE platform.outbox_id_seq FROM vouch_events;
REVOKE INSERT ON platform.outbox FROM vouch_events;
