-- Up Migration
-- Phase 21 (ADRs 0087, 0092): People Search's own data. Nothing here is a query: only the
-- person's discoverability choice, keyed hashes of filter sets with the (at most three) people a
-- narrow search resolved to, and the abuse flags. Retention: activity SEARCH_LOG_RETENTION_DAYS
-- (30), reviewed anomalies 90 days, settings with the account.
CREATE SCHEMA search;
GRANT USAGE ON SCHEMA search TO vouch_search;
ALTER DEFAULT PRIVILEGES IN SCHEMA search
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vouch_search;

-- Who can find me. NULL until the person chooses: there is no default, and NULL counts as
-- 'nobody' (ADR 0087).
CREATE TABLE search.settings (
  user_id uuid PRIMARY KEY,
  discoverability text CHECK (discoverability IN ('nobody', 'my_college', 'all_colleges')),
  chosen_at timestamptz,
  prompt_snoozed_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Discoverable people by college (the query's first filter).
CREATE INDEX settings_discoverable ON search.settings (discoverability)
  WHERE discoverability IN ('my_college', 'all_colleges');

-- One row per search that passed validation. `shape` is HMAC(SEARCH_LOG_SECRET, canonical
-- filters), so the same query repeats as the same hash but cannot be read back.
CREATE TABLE search.activity (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  shape bytea NOT NULL CHECK (octet_length(shape) = 32),
  filter_count smallint NOT NULL CHECK (filter_count BETWEEN 1 AND 8),
  has_name boolean NOT NULL,
  resolved_to uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(resolved_to) <= 3)
);
CREATE INDEX activity_user_at ON search.activity (user_id, at);
CREATE INDEX activity_at ON search.activity (at);

-- The review queue: one row per flag. No query, filter or target in it.
CREATE TABLE search.anomalies (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('same_target', 'blocked_or_passed', 'variant_burst', 'limit_hits')),
  count integer NOT NULL CHECK (count >= 1),
  window_hours integer NOT NULL CHECK (window_hours >= 1),
  recent_anomalies integer NOT NULL CHECK (recent_anomalies >= 1),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid,
  note text CHECK (char_length(note) <= 500)
);
CREATE INDEX anomalies_queue ON search.anomalies (status, created_at, id);
CREATE INDEX anomalies_user ON search.anomalies (user_id, created_at);

-- Down Migration
DROP SCHEMA search CASCADE;
