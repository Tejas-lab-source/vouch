-- Up Migration
-- Phase 26, stage B: the campus a post was written from (the author's campus at the time), so
-- the College Hub can show one campus. Never returned to clients. Null for older posts and for
-- authors without a campus; those show on every campus of the college. Nothing is removed.
ALTER TABLE gossip.posts ADD COLUMN campus_id uuid;
CREATE INDEX posts_campus_live ON gossip.posts (college_id, campus_id, live_at DESC)
  WHERE status = 'live';

-- Down Migration
DROP INDEX gossip.posts_campus_live;
ALTER TABLE gossip.posts DROP COLUMN campus_id;
