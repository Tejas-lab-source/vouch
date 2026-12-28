-- Up Migration
-- Phase 30 (ADR 0139, owner decision 1, correction A4). Expand-only: two columns are appended to
-- the published candidates view, so existing readers are unaffected. Discovery reads them with
-- `identity.student_status_v` to apply "Only show verified students" (both ways, off by
-- default) and the one-time notice about face-verified accounts.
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
    p.discovery_settings_version,
    p.verified_students_only,
    (p.face_notice_seen_at IS NOT NULL) AS face_notice_seen
  FROM profiles.profiles p
  WHERE p.status = 'active';

-- Down Migration
-- A view cannot lose columns with CREATE OR REPLACE: it is recreated as Phase 24 left it, with
-- discovery's training view that reads it (Phase 17, unchanged).
DROP VIEW discovery.training_profiles_v;
DROP VIEW profiles.candidates_v;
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
GRANT SELECT ON profiles.candidates_v TO vouch_views;
CREATE VIEW discovery.training_profiles_v AS
  SELECT c.user_id, c.looking_for, c.interests::int[] AS interests, c.drinking, c.smoking,
    c.workout, c.diet, c.course::int AS course
  FROM profiles.candidates_v c
  WHERE NOT EXISTS (
    SELECT 1 FROM discovery.taste_settings s WHERE s.user_id = c.user_id AND NOT s.personalise);
GRANT SELECT ON discovery.training_profiles_v TO vouch_recs_trainer;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON discovery.training_profiles_v FROM vouch_discovery;
