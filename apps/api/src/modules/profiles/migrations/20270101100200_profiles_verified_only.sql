-- Up Migration
-- Phase 30 (ADR 0139, owner decision 1 and correction A4): "Only show verified students". Off by
-- default; it works both ways, like "only my college". Until a student has seen the one-time
-- notice about face-verified accounts (`face_notice_seen_at`), face accounts are kept out of
-- what they see, as if the setting were on.
ALTER TABLE profiles.profiles
  ADD COLUMN verified_students_only boolean NOT NULL DEFAULT false,
  ADD COLUMN face_notice_seen_at timestamptz;

-- Phase 30 (ADR 0140): `face_photo` hides a face-verified account whose main photo is not the
-- face that passed the live check (the reference photo is never a profile photo).
ALTER TABLE profiles.profiles DROP CONSTRAINT profiles_hidden_reasons_check;
ALTER TABLE profiles.profiles ADD CONSTRAINT profiles_hidden_reasons_check
  CHECK (hidden_reasons <@ ARRAY['report', 'graduation', 'verification_request',
    'priority_report', 'reverification', 'account_deleted', 'profile_upgrade',
    'no_cover', 'face_photo']::text[]);

-- Down Migration
UPDATE profiles.profiles SET hidden_reasons = array_remove(hidden_reasons, 'face_photo');
UPDATE profiles.profiles SET status = 'pending' WHERE status = 'hidden' AND hidden_reasons = '{}';
ALTER TABLE profiles.profiles DROP CONSTRAINT profiles_hidden_reasons_check;
ALTER TABLE profiles.profiles ADD CONSTRAINT profiles_hidden_reasons_check
  CHECK (hidden_reasons <@ ARRAY['report', 'graduation', 'verification_request',
    'priority_report', 'reverification', 'account_deleted', 'profile_upgrade',
    'no_cover']::text[]);
ALTER TABLE profiles.profiles DROP COLUMN face_notice_seen_at, DROP COLUMN verified_students_only;
