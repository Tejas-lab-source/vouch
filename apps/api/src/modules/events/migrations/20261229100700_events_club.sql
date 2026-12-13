-- Up Migration
-- Phase 26, stage E: an event a club admin or editor creates for their club. Null for every
-- other event. The student host stays in host_id (staff and the host only); the event page
-- shows the club. Nothing is removed.
ALTER TABLE events.events ADD COLUMN club_id uuid;
CREATE INDEX events_club ON events.events (club_id, starts_at) WHERE club_id IS NOT NULL;

-- Down Migration
DROP INDEX events.events_club;
ALTER TABLE events.events DROP COLUMN club_id;
