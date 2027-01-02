-- Phase 33 (Stage 2): how many faces the automatic photo check found, when it counted them.
-- Null when faces were not counted (face check off, manual provider, or the daily cap).

-- Up Migration
ALTER TABLE media.uploads ADD COLUMN face_count smallint NULL CHECK (face_count >= 0);

-- Down Migration
ALTER TABLE media.uploads DROP COLUMN face_count;
