-- Up Migration
-- Phase 17, Stage 1 (ADR 0059). Published view for congestion control: how many likes a person
-- has received that they have not answered (no swipe back). Counts only, never who. Discovery
-- uses it to show people with a long queue a little less.
CREATE VIEW matching.like_backlog_v AS
  SELECT s.target_id AS user_id, count(*)::int AS pending
  FROM matching.swipes s
  WHERE s.direction = 1
    AND NOT EXISTS (
      SELECT 1 FROM matching.swipes r
      WHERE r.swiper_id = s.target_id AND r.target_id = s.swiper_id)
  GROUP BY s.target_id;
GRANT SELECT ON matching.like_backlog_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON matching.like_backlog_v FROM vouch_matching;

-- Down Migration
DROP VIEW matching.like_backlog_v;
