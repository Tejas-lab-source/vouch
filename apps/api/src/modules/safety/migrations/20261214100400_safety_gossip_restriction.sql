-- Up Migration
-- Phase 19 (ADRs 0075, 0078): a restriction can name Gossip, and Gossip's repeat-offender
-- restriction has its own trigger (`blocked_posts`). Widening only (expand-only).
ALTER TABLE safety.feature_restrictions DROP CONSTRAINT feature_restrictions_feature_check;
ALTER TABLE safety.feature_restrictions
  ADD CONSTRAINT feature_restrictions_feature_check CHECK (feature IN ('radar', 'gossip'));
ALTER TABLE safety.feature_restrictions DROP CONSTRAINT feature_restrictions_trigger_check;
ALTER TABLE safety.feature_restrictions
  ADD CONSTRAINT feature_restrictions_trigger_check
  CHECK (trigger IN ('admin', 'reports', 'anomaly', 'blocked_posts'));

-- Down Migration
DELETE FROM safety.feature_restrictions WHERE feature = 'gossip' OR trigger = 'blocked_posts';
ALTER TABLE safety.feature_restrictions DROP CONSTRAINT feature_restrictions_trigger_check;
ALTER TABLE safety.feature_restrictions
  ADD CONSTRAINT feature_restrictions_trigger_check CHECK (trigger IN ('admin', 'reports', 'anomaly'));
ALTER TABLE safety.feature_restrictions DROP CONSTRAINT feature_restrictions_feature_check;
ALTER TABLE safety.feature_restrictions
  ADD CONSTRAINT feature_restrictions_feature_check CHECK (feature IN ('radar'));
