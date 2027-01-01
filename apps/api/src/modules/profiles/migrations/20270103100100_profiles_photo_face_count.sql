-- Phase 33 (Stage 2): faces found on an approved profile photo (from photo.approved.v1), so the
-- owner can be told when the main photo does not clearly show one person. Null = not counted.

-- Up Migration
ALTER TABLE profiles.photos ADD COLUMN face_count smallint NULL CHECK (face_count >= 0);

-- Down Migration
ALTER TABLE profiles.photos DROP COLUMN face_count;
