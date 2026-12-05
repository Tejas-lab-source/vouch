-- Up Migration
-- Phase 16, Stage 1 (ADRs 0049, 0052). Profile v2: typed columns for everything matching will
-- read; prompts use the sections table. Expand-only: every column is nullable or has a default.
-- Catalog ids (interests, languages, course, home state) are checked by the use case against
-- the versioned catalog, not here, so a retired id never invalidates an old row.

-- Distinct elements, for CHECK constraints (a CHECK cannot hold a subquery).
CREATE FUNCTION profiles.distinct_elements(a anyarray) RETURNS boolean
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$ SELECT a IS NULL OR (SELECT count(DISTINCT x) FROM unnest(a) AS x) = cardinality(a) $$;

ALTER TABLE profiles.profiles
  ADD COLUMN looking_for text
    CHECK (looking_for IN ('long_term', 'short_term', 'figuring_out', 'new_friends')),
  ADD COLUMN relationship_style text
    CHECK (relationship_style IN ('monogamy', 'ethical_non_monogamy', 'polyamory',
      'relationship_anarchy', 'something_casual', 'not_sure', 'prefer_not_to_say')),
  ADD COLUMN relationship_style_visibility text
    CHECK (relationship_style_visibility IN ('profile', 'matching_only', 'hidden')),
  ADD COLUMN interests smallint[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(interests) = 0 OR cardinality(interests) BETWEEN 3 AND 10),
  ADD COLUMN drinking text CHECK (drinking IN ('never', 'sometimes', 'often', 'prefer_not')),
  ADD COLUMN smoking text CHECK (smoking IN ('never', 'sometimes', 'often', 'prefer_not')),
  ADD COLUMN workout text CHECK (workout IN ('never', 'sometimes', 'often')),
  ADD COLUMN diet text CHECK (diet IN ('vegetarian', 'eggetarian', 'non_vegetarian', 'vegan',
    'jain', 'prefer_not')),
  ADD COLUMN languages smallint[] NOT NULL DEFAULT '{}' CHECK (cardinality(languages) <= 5),
  ADD COLUMN home_state text CHECK (home_state ~ '^IN-[A-Z]{2}$'),
  ADD COLUMN height_cm smallint CHECK (height_cm BETWEEN 130 AND 220),
  ADD COLUMN course smallint CHECK (course BETWEEN 1 AND 1000),
  ADD COLUMN dealbreakers text[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(dealbreakers) <= 3
      AND dealbreakers <@ ARRAY['looking_for', 'relationship_style', 'smoking', 'diet']::text[]),
  -- A relationship style always travels with its visibility choice, and never without it.
  ADD CONSTRAINT profiles_style_visibility
    CHECK ((relationship_style IS NULL) = (relationship_style_visibility IS NULL)),
  ADD CONSTRAINT profiles_interests_distinct CHECK (profiles.distinct_elements(interests)),
  ADD CONSTRAINT profiles_languages_distinct CHECK (profiles.distinct_elements(languages)),
  ADD CONSTRAINT profiles_dealbreakers_distinct CHECK (profiles.distinct_elements(dealbreakers));

-- Down Migration
ALTER TABLE profiles.profiles
  DROP CONSTRAINT profiles_dealbreakers_distinct,
  DROP CONSTRAINT profiles_languages_distinct,
  DROP CONSTRAINT profiles_interests_distinct,
  DROP CONSTRAINT profiles_style_visibility,
  DROP COLUMN dealbreakers, DROP COLUMN course, DROP COLUMN height_cm, DROP COLUMN home_state,
  DROP COLUMN languages, DROP COLUMN diet, DROP COLUMN workout, DROP COLUMN smoking,
  DROP COLUMN drinking, DROP COLUMN interests, DROP COLUMN relationship_style_visibility,
  DROP COLUMN relationship_style, DROP COLUMN looking_for;
DROP FUNCTION profiles.distinct_elements(anyarray);
