-- Up Migration
-- Phase 16, Stage 1 (ADR 0050): a scan-rule hit in a bio or prompt answer opens a review item
-- as a system report, `via = 'profile_scan'`. One open item per person and category, so editing
-- the same text again does not pile up reports.
ALTER TABLE safety.reports DROP CONSTRAINT reports_via_check;
ALTER TABLE safety.reports ADD CONSTRAINT reports_via_check
  CHECK (via IN ('app', 'public_form', 'chat_scan', 'profile_scan'));
CREATE UNIQUE INDEX reports_open_profile_scan ON safety.reports (target_id, category)
  WHERE via = 'profile_scan' AND status = 'open';

-- Down Migration
DROP INDEX safety.reports_open_profile_scan;
DELETE FROM safety.reports WHERE via = 'profile_scan';
ALTER TABLE safety.reports DROP CONSTRAINT reports_via_check;
ALTER TABLE safety.reports ADD CONSTRAINT reports_via_check
  CHECK (via IN ('app', 'public_form', 'chat_scan'));
