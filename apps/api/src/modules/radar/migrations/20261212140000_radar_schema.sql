-- Up Migration
-- Phase 18 (ADRs 0067, 0068, 0070): Vouch Radar's settings and private zones. NO position data
-- lives here or anywhere in Postgres: live positions are grid cells in Redis for the length of a
-- session (ADR 0065). Retention: both tables go with the account and with withdrawal of the Radar
-- consent; neither is part of a lawful export (ADR 0070).
CREATE SCHEMA radar;
GRANT USAGE ON SCHEMA radar TO vouch_radar;
ALTER DEFAULT PRIVILEGES IN SCHEMA radar
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vouch_radar;

-- Who may see me. NULL until the person chooses: there is no default (owner decision, ADR 0067),
-- and a session cannot start while it is NULL.
CREATE TABLE radar.settings (
  user_id uuid PRIMARY KEY,
  visibility text CHECK (visibility IN ('nobody', 'matches_only', 'all_students')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- A private place: keyed hashes of the cell and its 8 neighbours. No coordinates, no cell ids, no
-- labels. `key_id` names the secret generation the hashes were made with (ADR 0068).
CREATE TABLE radar.private_zones (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  cell_hashes bytea[] NOT NULL CHECK (cardinality(cell_hashes) = 9),
  key_id smallint NOT NULL CHECK (key_id BETWEEN 1 AND 255),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX private_zones_user ON radar.private_zones (user_id, created_at);

-- Down Migration
DROP SCHEMA radar CASCADE;
