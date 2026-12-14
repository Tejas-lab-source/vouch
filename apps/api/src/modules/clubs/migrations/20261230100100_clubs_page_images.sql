-- Up Migration
-- Phase 26 follow-up: club admins change the logo and the cover. A new image waits in its
-- `pending_*` column until the photo check passes; the page keeps showing the old one (or the
-- generated placeholder) meanwhile. Nothing is shown before it passes.
ALTER TABLE clubs.clubs
  ADD COLUMN pending_logo_upload_id uuid,
  ADD COLUMN pending_cover_upload_id uuid;
CREATE INDEX clubs_pending_logo_idx ON clubs.clubs (pending_logo_upload_id)
  WHERE pending_logo_upload_id IS NOT NULL;
CREATE INDEX clubs_pending_cover_idx ON clubs.clubs (pending_cover_upload_id)
  WHERE pending_cover_upload_id IS NOT NULL;

ALTER TABLE clubs.approved_images DROP CONSTRAINT approved_images_purpose_check;
ALTER TABLE clubs.approved_images ADD CONSTRAINT approved_images_purpose_check
  CHECK (purpose IN ('post_image', 'club_logo', 'club_cover'));

-- Down Migration
-- Recorded covers may exist, so the old check is not validated against them.
ALTER TABLE clubs.approved_images DROP CONSTRAINT approved_images_purpose_check;
ALTER TABLE clubs.approved_images ADD CONSTRAINT approved_images_purpose_check
  CHECK (purpose IN ('post_image', 'club_logo')) NOT VALID;
DROP INDEX clubs.clubs_pending_cover_idx;
DROP INDEX clubs.clubs_pending_logo_idx;
ALTER TABLE clubs.clubs
  DROP COLUMN pending_cover_upload_id,
  DROP COLUMN pending_logo_upload_id;
