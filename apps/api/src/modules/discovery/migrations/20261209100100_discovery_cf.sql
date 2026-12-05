-- Up Migration
-- Phase 17, Stage 3 (ADR 0061). "People like you also liked": what the nightly trainer reads and
-- writes. The trainer logs in as a member of vouch_recs_trainer, which can read two published
-- views and write two output tables, and nothing else (no base table, no other schema).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vouch_recs_trainer') THEN
    CREATE ROLE vouch_recs_trainer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT;
  END IF;
END
$$;
GRANT USAGE ON SCHEMA discovery TO vouch_recs_trainer;

-- Likes, matches and ten-message conversations (positives) and passes (weak negatives), as
-- (who, whom, kind, when). Rows of students who turned "Personalise my deck" off are left out:
-- their behaviour is never learned from. No message text, no dwell, no positions.
CREATE VIEW discovery.training_events_v AS
  SELECT i.user_id, i.target_id, i.kind, i.created_at
  FROM discovery.interactions i
  WHERE i.kind IN (4, 5, 6, 10)
    AND NOT EXISTS (
      SELECT 1 FROM discovery.taste_settings s WHERE s.user_id = i.user_id AND NOT s.personalise);

-- The same profile features R4 learns from (ADR 0060), for the offline comparison with R4.
CREATE VIEW discovery.training_profiles_v AS
  SELECT c.user_id, c.looking_for, c.interests::int[] AS interests, c.drinking, c.smoking,
    c.workout, c.diet, c.course::int AS course
  FROM profiles.candidates_v c
  WHERE NOT EXISTS (
    SELECT 1 FROM discovery.taste_settings s WHERE s.user_id = c.user_id AND NOT s.personalise);

GRANT SELECT ON discovery.training_events_v, discovery.training_profiles_v TO vouch_recs_trainer;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON discovery.training_events_v, discovery.training_profiles_v
  FROM vouch_discovery;

-- One row per trained model. `usable` is decided by the trainer's offline evaluation (it beat R4
-- by the configured lift and the data was big enough); the API checks the same rules again.
CREATE TABLE discovery.cf_models (
  version integer PRIMARY KEY,
  trained_at timestamptz NOT NULL DEFAULT now(),
  window_days integer NOT NULL,
  dims integer NOT NULL CHECK (dims = 32),
  users integer NOT NULL CHECK (users >= 0),
  swipes integer NOT NULL CHECK (swipes >= 0),
  metrics jsonb NOT NULL,
  usable boolean NOT NULL,
  reason text
);

-- Two 32-number vectors per student: `vector` is what they like, `appeal` is how others like
-- them. About 260 bytes a student. Only written for a usable model; older versions are pruned.
CREATE TABLE discovery.user_vectors (
  model_version integer NOT NULL REFERENCES discovery.cf_models (version) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  vector real[] NOT NULL CHECK (array_length(vector, 1) = 32),
  appeal real[] NOT NULL CHECK (array_length(appeal, 1) = 32),
  PRIMARY KEY (model_version, user_id)
);
CREATE INDEX user_vectors_user ON discovery.user_vectors (user_id);

GRANT SELECT, INSERT, DELETE ON discovery.cf_models, discovery.user_vectors TO vouch_recs_trainer;

-- Down Migration
DROP TABLE discovery.user_vectors;
DROP TABLE discovery.cf_models;
DROP VIEW discovery.training_profiles_v;
DROP VIEW discovery.training_events_v;
REVOKE USAGE ON SCHEMA discovery FROM vouch_recs_trainer;
DROP ROLE IF EXISTS vouch_recs_trainer;
