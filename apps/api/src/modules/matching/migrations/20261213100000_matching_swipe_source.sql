-- Up Migration
-- Phase 18, Stage 4 (ADR 0066). A Radar wave is a like with source 'radar'. It is stored the
-- same way as a deck like (so a mutual wave matches through the same code), but it is silent:
-- it is not counted in "likes you have not answered" and does not reach the daily digest.
-- Existing rows are all deck swipes. Expand-only: a column with a default, a check, a view.
ALTER TABLE matching.swipes
  ADD COLUMN source text NOT NULL DEFAULT 'deck' CHECK (source IN ('deck', 'radar'));

-- Same columns as before; radar waves are not backlog.
CREATE OR REPLACE VIEW matching.like_backlog_v AS
  SELECT s.target_id AS user_id, count(*)::int AS pending
  FROM matching.swipes s
  WHERE s.direction = 1
    AND s.source = 'deck'
    AND NOT EXISTS (
      SELECT 1 FROM matching.swipes r
      WHERE r.swiper_id = s.target_id AND r.target_id = s.swiper_id)
  GROUP BY s.target_id;

-- Down Migration
CREATE OR REPLACE VIEW matching.like_backlog_v AS
  SELECT s.target_id AS user_id, count(*)::int AS pending
  FROM matching.swipes s
  WHERE s.direction = 1
    AND NOT EXISTS (
      SELECT 1 FROM matching.swipes r
      WHERE r.swiper_id = s.target_id AND r.target_id = s.swiper_id)
  GROUP BY s.target_id;
ALTER TABLE matching.swipes DROP COLUMN source;
