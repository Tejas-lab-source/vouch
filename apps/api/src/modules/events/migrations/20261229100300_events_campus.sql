-- Up Migration
-- Phase 26, stage B: the host's campus when the event was created, for the College Hub's
-- campus filter. Null for older events and hosts without a campus; those show on every campus
-- of the college. Nothing is removed.
ALTER TABLE events.events ADD COLUMN campus_id uuid;
CREATE INDEX events_college_campus ON events.events (college_id, campus_id, starts_at)
  WHERE status = 'live';

-- Down Migration
DROP INDEX events.events_college_campus;
ALTER TABLE events.events DROP COLUMN campus_id;
