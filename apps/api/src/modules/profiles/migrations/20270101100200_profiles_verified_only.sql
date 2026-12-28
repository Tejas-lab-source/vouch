-- Up Migration
-- Phase 30 (ADR 0139, owner decision 1 and correction A4): "Only show verified students". Off by
-- default; it works both ways, like "only my college". Until a student has seen the one-time
-- notice about face-verified accounts (`face_notice_seen_at`), face accounts are kept out of
-- what they see, as if the setting were on.
ALTER TABLE profiles.profiles
  ADD COLUMN verified_students_only boolean NOT NULL DEFAULT false,
  ADD COLUMN face_notice_seen_at timestamptz;

-- Down Migration
ALTER TABLE profiles.profiles DROP COLUMN face_notice_seen_at, DROP COLUMN verified_students_only;
