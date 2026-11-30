-- Up Migration
-- Phase 15B, Stage 0 (ADR 0040): what an upload is for. Every existing row and every old
-- client is a profile photo. Post images and club logos are created by the clubs module
-- through media's api; club proofs are private and never processed.
ALTER TABLE media.uploads
  ADD COLUMN purpose text NOT NULL DEFAULT 'profile_photo'
    CHECK (purpose IN ('profile_photo', 'post_image', 'club_logo', 'club_proof'));
CREATE INDEX uploads_user_purpose ON media.uploads (user_id, purpose, created_at);

-- Down Migration
DROP INDEX media.uploads_user_purpose;
ALTER TABLE media.uploads DROP COLUMN purpose;
