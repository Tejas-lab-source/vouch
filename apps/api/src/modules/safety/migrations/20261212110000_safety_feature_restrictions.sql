-- Up Migration
-- Phase 18 (ADR 0069): per-user, per-feature restrictions. A restriction stops one feature (Vouch
-- Radar) and nothing else: the person still signs in, matches and chats. Made by staff, or
-- automatically (enough distinct, weighted reporters; repeated location anomalies). Every
-- automatic one waits in the review queue (`review = 'pending'`) until a moderator keeps or lifts
-- it. Retention: kept while active; finished rows go with the nightly purge.
CREATE TABLE safety.feature_restrictions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  feature text NOT NULL CHECK (feature IN ('radar')),
  source text NOT NULL CHECK (source IN ('admin', 'auto')),
  trigger text NOT NULL CHECK (trigger IN ('admin', 'reports', 'anomaly')),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  lifted_at timestamptz,
  lifted_by uuid,
  review text NOT NULL DEFAULT 'not_needed'
    CHECK (review IN ('not_needed', 'pending', 'kept', 'lifted')),
  reviewed_at timestamptz,
  reviewed_by uuid,
  anomaly_count integer CHECK (anomaly_count IS NULL OR anomaly_count >= 0),
  CHECK (expires_at IS NULL OR expires_at > created_at),
  CHECK ((lifted_at IS NULL) = (lifted_by IS NULL)),
  CHECK ((source = 'auto') = (trigger <> 'admin')),
  CHECK ((review IN ('kept', 'lifted')) = (reviewed_at IS NOT NULL))
);
-- At most one open restriction per user and feature.
CREATE UNIQUE INDEX feature_restrictions_open
  ON safety.feature_restrictions (user_id, feature) WHERE lifted_at IS NULL;
CREATE INDEX feature_restrictions_review
  ON safety.feature_restrictions (created_at DESC) WHERE review = 'pending';
CREATE INDEX feature_restrictions_created ON safety.feature_restrictions (created_at DESC, id DESC);

-- The reports an automatic restriction counted, with the weight each one carried.
CREATE TABLE safety.feature_restriction_reports (
  restriction_id uuid NOT NULL REFERENCES safety.feature_restrictions (id) ON DELETE CASCADE,
  report_id uuid NOT NULL,
  weight real NOT NULL CHECK (weight >= 0 AND weight <= 1),
  PRIMARY KEY (restriction_id, report_id)
);

-- A published view of restrictions that are not lifted: the radar read path joins it in the same
-- statement as every other safety rule. The reader compares `expires_at` with its own clock.
CREATE VIEW safety.active_feature_restrictions_v AS
  SELECT user_id, feature, expires_at FROM safety.feature_restrictions WHERE lifted_at IS NULL;
GRANT SELECT ON safety.active_feature_restrictions_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON safety.active_feature_restrictions_v FROM vouch_safety;

-- Down Migration
DROP VIEW safety.active_feature_restrictions_v;
DROP TABLE safety.feature_restriction_reports;
DROP TABLE safety.feature_restrictions;
