-- Up Migration
-- Phase 21 (ADR 0093): a like from Search is a like with source 'search'. Widening a CHECK only
-- (expand-only). The silent-like views already filter on source = 'deck', so a search like is not
-- counted as "a like you have not answered" and does not reach the digest.
ALTER TABLE matching.swipes DROP CONSTRAINT swipes_source_check;
ALTER TABLE matching.swipes
  ADD CONSTRAINT swipes_source_check CHECK (source IN ('deck', 'radar', 'search'));

-- Down Migration
DELETE FROM matching.swipes WHERE source = 'search';
ALTER TABLE matching.swipes DROP CONSTRAINT swipes_source_check;
ALTER TABLE matching.swipes
  ADD CONSTRAINT swipes_source_check CHECK (source IN ('deck', 'radar'));
