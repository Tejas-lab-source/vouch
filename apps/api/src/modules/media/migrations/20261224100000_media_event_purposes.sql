-- Up Migration
-- Phase 23 follow-up: event covers (public after moderation, under `events/`) and event
-- organiser documents (private, sealed by events, never processed).
ALTER TABLE media.uploads DROP CONSTRAINT uploads_purpose_check;
ALTER TABLE media.uploads ADD CONSTRAINT uploads_purpose_check
  CHECK (purpose IN ('profile_photo', 'post_image', 'club_logo', 'club_proof', 'event_cover',
    'event_organiser_doc'));

-- Down Migration
-- Rows with the new purposes may exist, so the old check is not validated against them.
ALTER TABLE media.uploads DROP CONSTRAINT uploads_purpose_check;
ALTER TABLE media.uploads ADD CONSTRAINT uploads_purpose_check
  CHECK (purpose IN ('profile_photo', 'post_image', 'club_logo', 'club_proof')) NOT VALID;
