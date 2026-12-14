-- Up Migration
-- Phase 26 follow-up: club covers (public after moderation, under `clubs/`, like club logos).
ALTER TABLE media.uploads DROP CONSTRAINT uploads_purpose_check;
ALTER TABLE media.uploads ADD CONSTRAINT uploads_purpose_check
  CHECK (purpose IN ('profile_photo', 'post_image', 'club_logo', 'club_cover', 'club_proof',
    'event_cover', 'event_organiser_doc'));

-- Down Migration
-- Rows with the new purpose may exist, so the old check is not validated against them.
ALTER TABLE media.uploads DROP CONSTRAINT uploads_purpose_check;
ALTER TABLE media.uploads ADD CONSTRAINT uploads_purpose_check
  CHECK (purpose IN ('profile_photo', 'post_image', 'club_logo', 'club_proof', 'event_cover',
    'event_organiser_doc')) NOT VALID;
