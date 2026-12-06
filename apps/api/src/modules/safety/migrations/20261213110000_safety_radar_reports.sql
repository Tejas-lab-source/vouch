-- Up Migration
-- Phase 18, Stage 4 (ADR 0069, 0071). A report can come from a Radar card. It carries no
-- position, only the same evidence card as a profile report.
ALTER TABLE safety.reports DROP CONSTRAINT reports_context_check;
ALTER TABLE safety.reports ADD CONSTRAINT reports_context_check
  CHECK (context IN ('profile', 'chat', 'post', 'club', 'radar'));
CREATE INDEX reports_radar_recent ON safety.reports (target_id, created_at)
  WHERE context = 'radar';

-- Down Migration
DROP INDEX safety.reports_radar_recent;
DELETE FROM safety.reports WHERE context = 'radar';
ALTER TABLE safety.reports DROP CONSTRAINT reports_context_check;
ALTER TABLE safety.reports ADD CONSTRAINT reports_context_check
  CHECK (context IN ('profile', 'chat', 'post', 'club'));
