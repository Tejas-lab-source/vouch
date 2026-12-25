-- Up Migration
-- Phase 29 (ADR 0135): campus areas for the Radar activity map, named by staff. Public places
-- only (a library, a canteen): a name and geohash-6/7 cells per campus cluster. No person and no
-- position is ever stored here; activity levels are computed from live presence in Redis.
CREATE TABLE radar.campus_areas (
  id uuid PRIMARY KEY,
  cluster_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  cells text[] NOT NULL CHECK (cardinality(cells) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX campus_areas_cluster ON radar.campus_areas (cluster_id, name);

-- Down Migration
DROP TABLE radar.campus_areas;
