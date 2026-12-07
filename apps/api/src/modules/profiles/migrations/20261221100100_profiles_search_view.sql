-- Up Migration
-- Phase 21 (ADRs 0089, 0094): what People Search may read of a profile. Expand-only.
--
-- profiles.search_norm: the name key. First name only, lower case, unaccented, aspirates and
-- long vowels folded (kh gh ch jh th dh bh -> k g c j t d b; sh -> s; ph -> f; ee -> i;
-- oo -> u; w -> v), repeated letters collapsed. The JavaScript twin (search/domain/name.js) must
-- stay identical; a test compares both on a corpus.
CREATE FUNCTION profiles.search_norm(input text) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT regexp_replace(
    replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
      replace(replace(replace(
        regexp_replace(
          split_part(btrim(lower(public.unaccent('public.unaccent'::regdictionary, input))), ' ', 1),
          '[^a-z]', '', 'g'),
        'kh', 'k'), 'gh', 'g'), 'ch', 'c'), 'jh', 'j'), 'th', 't'), 'dh', 'd'), 'bh', 'b'),
        'ph', 'f'), 'sh', 's'), 'ee', 'i'), 'oo', 'u'), 'w', 'v'), 'ii', 'i'), 'uu', 'u'),
    '(.)\1+', '\1', 'g')
$$;

CREATE INDEX profiles_search_name_trgm ON profiles.profiles
  USING gin (profiles.search_norm(name) gin_trgm_ops) WHERE status = 'active';

-- The masked view. A public profile exposes its public fields; a private (or not yet chosen)
-- profile exposes only the fields its owner chose for the preview card (`visible_fields`).
-- Everything else is NULL here, so no SQL over this view can filter on a hidden field.
-- The first name key, the college and the birth date (for the age, which the preview shows) are
-- always visible. Last names are never published. Graduation year is not here: it comes from
-- identity and is only used for public profiles (ADR 0089).
CREATE VIEW profiles.search_people_v AS
  SELECT
    p.user_id,
    p.college_id,
    p.cluster_id,
    p.birth_date,
    profiles.search_norm(p.name) AS name_norm,
    (COALESCE(p.visibility_mode, 'private') = 'public') AS is_public,
    CASE WHEN COALESCE(p.visibility_mode, 'private') = 'public' OR 'course' = ANY (p.visible_fields)
         THEN p.course END AS course,
    CASE WHEN COALESCE(p.visibility_mode, 'private') = 'public' OR 'homeState' = ANY (p.visible_fields)
         THEN p.home_state END AS home_state,
    CASE WHEN COALESCE(p.visibility_mode, 'private') = 'public' OR 'interests' = ANY (p.visible_fields)
         THEN p.interests END AS interests
  FROM profiles.profiles p
  WHERE p.status = 'active' AND p.name IS NOT NULL;
GRANT SELECT ON profiles.search_people_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON profiles.search_people_v FROM vouch_profiles;

-- Down Migration
DROP VIEW profiles.search_people_v;
DROP INDEX profiles.profiles_search_name_trgm;
DROP FUNCTION profiles.search_norm(text);
