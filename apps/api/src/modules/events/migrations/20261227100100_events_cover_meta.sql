-- Up Migration
-- Phase 25 (ADR 0127): size and dominant colour of an event cover, for feed placeholders. New
-- covers only; older rows keep NULL.
ALTER TABLE events.cover_images ADD COLUMN meta jsonb;
ALTER TABLE events.events ADD COLUMN cover_meta jsonb;

-- Down Migration
ALTER TABLE events.events DROP COLUMN cover_meta;
ALTER TABLE events.cover_images DROP COLUMN meta;
