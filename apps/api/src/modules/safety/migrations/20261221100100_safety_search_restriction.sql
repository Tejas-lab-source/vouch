-- Up Migration
-- Phase 21 (ADR 0092): a restriction can name Search. Widening only (expand-only).
ALTER TABLE safety.feature_restrictions DROP CONSTRAINT feature_restrictions_feature_check;
ALTER TABLE safety.feature_restrictions
  ADD CONSTRAINT feature_restrictions_feature_check CHECK (feature IN ('radar', 'gossip', 'search'));

-- Down Migration
DELETE FROM safety.feature_restrictions WHERE feature = 'search';
ALTER TABLE safety.feature_restrictions DROP CONSTRAINT feature_restrictions_feature_check;
ALTER TABLE safety.feature_restrictions
  ADD CONSTRAINT feature_restrictions_feature_check CHECK (feature IN ('radar', 'gossip'));
