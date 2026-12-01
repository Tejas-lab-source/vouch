-- Up Migration
-- Phase 15B (ADR 0043): the clubs module's role, and two reasons to decrypt personal data.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vouch_clubs') THEN
    CREATE ROLE vouch_clubs NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT;
  END IF;
END
$$;
GRANT vouch_views TO vouch_clubs;
-- (end of roles: scripts/backup.js prepareRestore runs the part above on a new instance)
-- club_notice: the user's own email for a club access decision, renewal or post outcome;
-- club_review: staff opening a club access request's proof or faculty coordinator.
ALTER TABLE platform.pii_access_log DROP CONSTRAINT pii_access_log_purpose_check;
ALTER TABLE platform.pii_access_log ADD CONSTRAINT pii_access_log_purpose_check
  CHECK (purpose IN ('login_alert', 'appeal', 'lawful_request', 'grievance',
    'verification_review', 'face_match', 'security_notice', 'user_export', 'club_notice',
    'club_review'));
GRANT INSERT ON platform.pii_access_log TO vouch_clubs;
GRANT USAGE ON SEQUENCE platform.pii_access_log_id_seq TO vouch_clubs;

-- Down Migration
REVOKE USAGE ON SEQUENCE platform.pii_access_log_id_seq FROM vouch_clubs;
REVOKE INSERT ON platform.pii_access_log FROM vouch_clubs;
-- The log is append-only: rows with the new purposes stay, so the old check is not validated.
ALTER TABLE platform.pii_access_log DROP CONSTRAINT pii_access_log_purpose_check;
ALTER TABLE platform.pii_access_log ADD CONSTRAINT pii_access_log_purpose_check
  CHECK (purpose IN ('login_alert', 'appeal', 'lawful_request', 'grievance',
    'verification_review', 'face_match', 'security_notice', 'user_export')) NOT VALID;
REVOKE vouch_views FROM vouch_clubs;
DROP ROLE IF EXISTS vouch_clubs;
