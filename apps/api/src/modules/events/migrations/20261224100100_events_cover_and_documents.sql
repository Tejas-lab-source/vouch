-- Up Migration
-- Phase 23 follow-up. Event covers use the media photo check (fail closed): the outcome of each
-- cover upload is recorded by upload id, and an event waits in `pending_moderation` (with the
-- status it goes to after the check in `after_cover`) until its cover passes. An organiser
-- document is stored sealed in private storage (`document_key`) and deleted
-- EVENTS_DOCUMENT_RETENTION_DAYS after the final decision (`purge_document_after`).
CREATE TABLE events.cover_images (
  upload_id uuid PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('approved', 'rejected')),
  key400 text CHECK (key400 IS NULL OR key400 LIKE 'events/%'),
  key1080 text CHECK (key1080 IS NULL OR key1080 LIKE 'events/%'),
  decided_at timestamptz NOT NULL
);
ALTER TABLE events.events
  ADD COLUMN after_cover text CHECK (after_cover IN ('live', 'pending_approval'));
CREATE INDEX events_cover_upload ON events.events (cover_upload_id)
  WHERE cover_upload_id IS NOT NULL;
ALTER TABLE events.host_applications ADD COLUMN purge_document_after timestamptz;
CREATE INDEX host_applications_document_purge ON events.host_applications (purge_document_after)
  WHERE document_key IS NOT NULL;

-- Down Migration
DROP INDEX events.host_applications_document_purge;
ALTER TABLE events.host_applications DROP COLUMN purge_document_after;
DROP INDEX events.events_cover_upload;
ALTER TABLE events.events DROP COLUMN after_cover;
DROP TABLE events.cover_images;
