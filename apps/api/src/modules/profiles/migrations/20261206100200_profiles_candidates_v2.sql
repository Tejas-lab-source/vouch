-- Up Migration
-- Phase 16, Stage 1 (ADR 0049, 0052). The published view gains the matching columns, for
-- Phase 17. Columns are appended, so existing readers (discovery) are unaffected.
-- A relationship style whose owner chose `hidden` is never published: the style is NULL, and
-- a dealbreaker on it is dropped. `matching_only` and `profile` are published to matching only
-- (cards show it for `profile` alone).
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
         ELSE p.relationship_style END AS relationship_style
  FROM profiles.profiles p
  WHERE p.status = 'active';

-- Down Migration
DROP VIEW profiles.candidates_v;
CREATE VIEW profiles.candidates_v AS
  SELECT
    p.user_id, p.college_id, p.cluster_id, p.gender, p.interested_in, p.birth_date, p.min_age,
    p.max_age, p.last_active_at, p.created_at,
    (SELECT count(*) FROM profiles.photos ph
      WHERE ph.user_id = p.user_id AND ph.status = 'approved') AS approved_photos,
    p.only_my_college
  FROM profiles.profiles p
  WHERE p.status = 'active';
GRANT SELECT ON profiles.candidates_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON profiles.candidates_v FROM vouch_profiles;
