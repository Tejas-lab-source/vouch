-- Up Migration
-- Phase 17, Stage 2 (ADR 0060). Durable copy of the learning counters (Redis holds the live ones)
-- and each student's compact taste summary. Counts per feature only: no message text, no
-- location, nobody else's identity. Cleared by "Reset my recommendations" and by deletion.

-- shown: times a card with this feature was shown. liked: likes on such cards, in hundredths
-- (a like from a very selective swiper counts less than 100, ADR 0060). feature is namespaced
-- ('i:101', 'lf:long_term', 'ls:smoking:never', 'dg:vegetarian_group', 'c:12'; '_' is the total).
-- The primary key is the only index, and the fillfactor leaves room for HOT updates.
CREATE TABLE discovery.taste_counts (
  user_id uuid NOT NULL,
  feature text NOT NULL,
  shown integer NOT NULL DEFAULT 0 CHECK (shown >= 0),
  liked integer NOT NULL DEFAULT 0 CHECK (liked >= 0),
  PRIMARY KEY (user_id, feature)
) WITH (fillfactor = 70);

-- About 200 bytes per student: swipes seen, overall like rate, and the top ~32 feature weights.
CREATE TABLE discovery.taste_summary (
  user_id uuid PRIMARY KEY,
  swipes integer NOT NULL DEFAULT 0 CHECK (swipes >= 0),
  overall real NOT NULL DEFAULT 0 CHECK (overall >= 0 AND overall <= 1),
  weights jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
) WITH (fillfactor = 70);

-- "Personalise my deck". A missing row means on.
CREATE TABLE discovery.taste_settings (
  user_id uuid PRIMARY KEY,
  personalise boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Down Migration
DROP TABLE discovery.taste_settings;
DROP TABLE discovery.taste_summary;
DROP TABLE discovery.taste_counts;
