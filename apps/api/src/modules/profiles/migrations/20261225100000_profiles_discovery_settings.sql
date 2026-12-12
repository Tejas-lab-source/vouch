-- Up Migration
-- Phase 24 (ADRs 0113, 0114, 0115, 0118). Expand-only.
--
-- College filter (who I want to see) and college visibility (who may see me) replace the
-- bilateral `only_my_college`. The backfill keeps every existing user's behaviour identical:
-- `only_my_college = true` becomes `my_college` on both, so nobody who restricted their profile
-- becomes visible to another college. `only_my_college` stays, kept in sync by the application
-- (= college_visibility = 'my_college'), and is deprecated.
ALTER TABLE profiles.profiles
  ADD COLUMN college_filter text NOT NULL DEFAULT 'all_colleges'
    CHECK (college_filter IN ('my_college', 'all_colleges')),
  ADD COLUMN college_visibility text NOT NULL DEFAULT 'all_colleges'
    CHECK (college_visibility IN ('my_college', 'all_colleges')),
  -- The discovery cluster (NULL = the home cluster in `cluster_id`, which stays tied to the
  -- verified college and is never edited by the student). No foreign key across schemas, as
  -- elsewhere: the application validates it against platform.campus_clusters and resets a
  -- cluster that no longer exists to home.
  ADD COLUMN discovery_cluster_id uuid,
  -- Incremented with every change of discovery cluster, college filter or visibility; decks
  -- built for an older version are never served (ADR 0114).
  ADD COLUMN discovery_settings_version integer NOT NULL DEFAULT 0
    CHECK (discovery_settings_version >= 0),
  -- First activation (ADR 0118) and whether the one-time success screen was seen.
  ADD COLUMN activated_at timestamptz,
  ADD COLUMN activation_seen_at timestamptz;

UPDATE profiles.profiles
  SET college_filter = CASE WHEN only_my_college THEN 'my_college' ELSE 'all_colleges' END,
      college_visibility = CASE WHEN only_my_college THEN 'my_college' ELSE 'all_colleges' END;

-- Profiles that are (or were) live already count as activated, and never see the success screen
-- or emit a second `profile.onboarded.v1`.
UPDATE profiles.profiles
  SET activated_at = COALESCE(onboarding_completed_at, updated_at),
      activation_seen_at = COALESCE(onboarding_completed_at, updated_at)
  WHERE status = 'active' OR onboarding_completed_at IS NOT NULL;

-- "Present in cluster K" = cluster_id = K OR discovery_cluster_id = K. The first branch keeps
-- using `profiles_candidates`; this partial index serves visitors.
CREATE INDEX profiles_candidates_visiting
  ON profiles.profiles (discovery_cluster_id, gender, last_active_at DESC)
  WHERE status = 'active' AND discovery_cluster_id IS NOT NULL;

-- Columns are appended to the published view, so existing readers are unaffected.
CREATE OR REPLACE VIEW profiles.candidates_v AS
  SELECT
    p.user_id,
    p.college_id,
    p.cluster_id,
    p.gender,
    p.interested_in,
    p.birth_date,
    p.min_age,
    p.max_age,
    p.last_active_at,
    p.created_at,
    (SELECT count(*) FROM profiles.photos ph
      WHERE ph.user_id = p.user_id AND ph.status = 'approved') AS approved_photos,
    p.only_my_college,
    p.looking_for,
    p.interests,
    p.drinking,
    p.smoking,
    p.workout,
    p.diet,
    p.languages,
    p.course,
    CASE WHEN p.relationship_style_visibility = 'hidden' THEN array_remove(p.dealbreakers, 'relationship_style')
         ELSE p.dealbreakers END AS dealbreakers,
    CASE WHEN p.relationship_style_visibility = 'hidden' THEN NULL
         ELSE p.relationship_style END AS relationship_style,
    p.college_filter,
    p.college_visibility,
    p.discovery_cluster_id,
    COALESCE(p.discovery_cluster_id, p.cluster_id) AS effective_cluster_id,
    p.discovery_settings_version
  FROM profiles.profiles p
  WHERE p.status = 'active';

-- Down Migration
CREATE OR REPLACE VIEW profiles.candidates_v AS
  SELECT
    p.user_id, p.college_id, p.cluster_id, p.gender, p.interested_in, p.birth_date, p.min_age,
    p.max_age, p.last_active_at, p.created_at,
    (SELECT count(*) FROM profiles.photos ph
      WHERE ph.user_id = p.user_id AND ph.status = 'approved') AS approved_photos,
    p.only_my_college, p.looking_for, p.interests, p.drinking, p.smoking, p.workout, p.diet,
    p.languages, p.course,
    CASE WHEN p.relationship_style_visibility = 'hidden' THEN array_remove(p.dealbreakers, 'relationship_style')
         ELSE p.dealbreakers END AS dealbreakers,
    CASE WHEN p.relationship_style_visibility = 'hidden' THEN NULL
         ELSE p.relationship_style END AS relationship_style,
    -- A view cannot lose columns in place, and discovery's trainer views depend on this one:
    -- the Phase 24 columns stay, as constants, until an older down migration rebuilds the view.
    'all_colleges'::text AS college_filter, 'all_colleges'::text AS college_visibility,
    NULL::uuid AS discovery_cluster_id, p.cluster_id AS effective_cluster_id,
    0 AS discovery_settings_version
  FROM profiles.profiles p
  WHERE p.status = 'active';
DROP INDEX profiles.profiles_candidates_visiting;
ALTER TABLE profiles.profiles
  DROP COLUMN college_filter, DROP COLUMN college_visibility, DROP COLUMN discovery_cluster_id,
  DROP COLUMN discovery_settings_version, DROP COLUMN activated_at, DROP COLUMN activation_seen_at;
