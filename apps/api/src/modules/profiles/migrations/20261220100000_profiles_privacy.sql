-- Up Migration
-- Phase 20 (ADR 0080-0086): private / public profiles. Expand-only.
-- visibility_mode has NO default: new users must choose (NULL = not chosen, treated as private).
ALTER TABLE profiles.profiles
  ADD COLUMN visibility_mode text CHECK (visibility_mode IN ('public', 'private')),
  ADD COLUMN privacy_chosen_at timestamptz,
  ADD COLUMN visible_fields text[] NOT NULL DEFAULT '{}',
  ADD COLUMN cover_photo_id uuid,
  ADD COLUMN privacy_prompt_snoozed_until timestamptz;

-- Existing users are migrated to public (ADR 0086); privacy_chosen_at stays NULL so the
-- one-time in-app prompt is shown.
UPDATE profiles.profiles SET visibility_mode = 'public';

-- Where a photo's bytes live now, and the cover-photo face check (lazy, per photo).
ALTER TABLE profiles.photos
  ADD COLUMN location text NOT NULL DEFAULT 'public' CHECK (location IN ('public', 'private')),
  ADD COLUMN target_location text NOT NULL DEFAULT 'public' CHECK (target_location IN ('public', 'private')),
  ADD COLUMN face_match text CHECK (face_match IN ('match', 'no_match', 'no_template')),
  ADD COLUMN face_checked_at timestamptz;

ALTER TABLE profiles.profiles DROP CONSTRAINT profiles_hidden_reasons_check;
ALTER TABLE profiles.profiles ADD CONSTRAINT profiles_hidden_reasons_check
  CHECK (hidden_reasons <@ ARRAY['report', 'graduation', 'verification_request',
    'priority_report', 'reverification', 'account_deleted', 'profile_upgrade',
    'no_cover']::text[]);

-- Published view for other modules: mode only, never the field set or photo keys.
CREATE VIEW profiles.visibility_v AS
  SELECT user_id, COALESCE(visibility_mode, 'private') AS visibility_mode FROM profiles.profiles;
GRANT SELECT ON profiles.visibility_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON profiles.visibility_v FROM vouch_profiles;

-- Down Migration
DROP VIEW profiles.visibility_v;
UPDATE profiles.profiles SET hidden_reasons = array_remove(hidden_reasons, 'no_cover');
ALTER TABLE profiles.profiles DROP CONSTRAINT profiles_hidden_reasons_check;
ALTER TABLE profiles.profiles ADD CONSTRAINT profiles_hidden_reasons_check
  CHECK (hidden_reasons <@ ARRAY['report', 'graduation', 'verification_request',
    'priority_report', 'reverification', 'account_deleted', 'profile_upgrade']::text[]);
ALTER TABLE profiles.photos DROP COLUMN face_checked_at, DROP COLUMN face_match,
  DROP COLUMN target_location, DROP COLUMN location;
ALTER TABLE profiles.profiles DROP COLUMN privacy_prompt_snoozed_until, DROP COLUMN cover_photo_id,
  DROP COLUMN visible_fields, DROP COLUMN privacy_chosen_at, DROP COLUMN visibility_mode;
