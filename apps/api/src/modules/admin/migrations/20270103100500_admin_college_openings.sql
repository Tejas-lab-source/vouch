-- Up Migration
-- Phase 33, Stage 6: admins set or clear a college's opening date (audited in admin.audit_log).
GRANT SELECT, INSERT, UPDATE, DELETE ON platform.college_openings TO vouch_admin;

-- Down Migration
REVOKE SELECT, INSERT, UPDATE, DELETE ON platform.college_openings FROM vouch_admin;
