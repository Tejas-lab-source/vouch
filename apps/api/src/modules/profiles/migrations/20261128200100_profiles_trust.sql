-- Up Migration
-- Phase 15A, Stage 2 (ADRs 0029, 0038).
-- "Only my college" (off by default): the deck shows only students of the same college, and
-- the profile is shown only to them.
ALTER TABLE profiles.profiles
  ADD COLUMN only_my_college boolean NOT NULL DEFAULT false,
  -- Why a hidden profile is hidden. It stays hidden while any reason remains, so lifting one
  -- (a re-verified graduation) never undoes another (a report).
  ADD COLUMN hidden_reasons text[] NOT NULL DEFAULT '{}'
    CHECK (hidden_reasons <@ ARRAY['report', 'graduation', 'verification_request',
      'priority_report']::text[]);
UPDATE profiles.profiles SET hidden_reasons = '{report}' WHERE status = 'hidden';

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
    p.only_my_college
  FROM profiles.profiles p
  WHERE p.status = 'active';

-- Down Migration
DROP VIEW profiles.candidates_v;
CREATE VIEW profiles.candidates_v AS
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
      WHERE ph.user_id = p.user_id AND ph.status = 'approved') AS approved_photos
  FROM profiles.profiles p
  WHERE p.status = 'active';
GRANT SELECT ON profiles.candidates_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON profiles.candidates_v FROM vouch_profiles;
ALTER TABLE profiles.profiles DROP COLUMN hidden_reasons, DROP COLUMN only_my_college;
