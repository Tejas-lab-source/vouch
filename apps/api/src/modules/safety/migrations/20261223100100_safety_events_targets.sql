-- Up Migration
-- Phase 23 (ADRs 0103, 0110): an event can be reported (a content report, owned by events through
-- the report pipelines), a host or attendee is reported as a user with context 'event', and a
-- restriction can name hosting (`events_host`). Widening only (expand-only).
ALTER TABLE safety.reports DROP CONSTRAINT reports_target_shape;
ALTER TABLE safety.reports DROP CONSTRAINT reports_target_type_check;
ALTER TABLE safety.reports ADD CONSTRAINT reports_target_type_check
  CHECK (target_type IN ('user', 'post', 'club', 'event'));
ALTER TABLE safety.reports ADD CONSTRAINT reports_target_shape CHECK (
  (target_type = 'user' AND target_id IS NOT NULL AND target_ref IS NULL)
  OR (target_type IN ('post', 'club', 'event') AND target_id IS NULL AND target_ref IS NOT NULL)
);
ALTER TABLE safety.reports DROP CONSTRAINT reports_context_check;
ALTER TABLE safety.reports ADD CONSTRAINT reports_context_check
  CHECK (context IN ('profile', 'chat', 'post', 'club', 'radar', 'event'));
CREATE INDEX reports_event_recent ON safety.reports (target_id, created_at)
  WHERE context = 'event';
ALTER TABLE safety.feature_restrictions DROP CONSTRAINT feature_restrictions_feature_check;
ALTER TABLE safety.feature_restrictions
  ADD CONSTRAINT feature_restrictions_feature_check
  CHECK (feature IN ('radar', 'gossip', 'search', 'events_host'));

-- Facts events needs about a person, as published views (no table reads across modules).
-- A passed face check, and upheld reports against a person in a window.
CREATE VIEW safety.events_face_passed_v AS
  SELECT DISTINCT user_id FROM safety.face_checks WHERE status = 'passed';
GRANT SELECT ON safety.events_face_passed_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON safety.events_face_passed_v FROM vouch_safety;
CREATE VIEW safety.events_upheld_reports_v AS
  SELECT target_id AS user_id, id AS report_id, closed_at
  FROM safety.reports
  WHERE status = 'actioned' AND target_type = 'user' AND resolution IN ('warn', 'hide', 'ban', 'remove');
GRANT SELECT ON safety.events_upheld_reports_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON safety.events_upheld_reports_v FROM vouch_safety;
CREATE VIEW safety.events_upheld_event_reports_v AS
  SELECT target_ref AS event_id, id AS report_id, closed_at
  FROM safety.reports
  WHERE status = 'actioned' AND target_type = 'event' AND resolution IN ('warn', 'hide', 'ban', 'remove');
GRANT SELECT ON safety.events_upheld_event_reports_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON safety.events_upheld_event_reports_v FROM vouch_safety;

-- Down Migration
DROP VIEW safety.events_upheld_event_reports_v;
DROP VIEW safety.events_upheld_reports_v;
DROP VIEW safety.events_face_passed_v;
DELETE FROM safety.feature_restrictions WHERE feature = 'events_host';
ALTER TABLE safety.feature_restrictions DROP CONSTRAINT feature_restrictions_feature_check;
ALTER TABLE safety.feature_restrictions
  ADD CONSTRAINT feature_restrictions_feature_check CHECK (feature IN ('radar', 'gossip', 'search'));
DROP INDEX safety.reports_event_recent;
DELETE FROM safety.reports WHERE target_type = 'event' OR context = 'event';
ALTER TABLE safety.reports DROP CONSTRAINT reports_context_check;
ALTER TABLE safety.reports ADD CONSTRAINT reports_context_check
  CHECK (context IN ('profile', 'chat', 'post', 'club', 'radar'));
ALTER TABLE safety.reports DROP CONSTRAINT reports_target_shape;
ALTER TABLE safety.reports DROP CONSTRAINT reports_target_type_check;
ALTER TABLE safety.reports ADD CONSTRAINT reports_target_type_check
  CHECK (target_type IN ('user', 'post', 'club'));
ALTER TABLE safety.reports ADD CONSTRAINT reports_target_shape CHECK (
  (target_type = 'user' AND target_id IS NOT NULL AND target_ref IS NULL)
  OR (target_type IN ('post', 'club') AND target_id IS NULL AND target_ref IS NOT NULL)
);
