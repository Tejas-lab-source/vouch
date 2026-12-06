-- Up Migration
-- Phase 18 (ADR 0067): the pairs that are matched right now, for Radar's "matches only" setting
-- and its matched-person card. Unmatched and anonymised pairs are not in it.
CREATE VIEW matching.active_matches_v AS
  SELECT id, user_low, user_high
  FROM matching.matches
  WHERE unmatched_at IS NULL AND anonymised_at IS NULL;
GRANT SELECT ON matching.active_matches_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON matching.active_matches_v FROM vouch_matching;

-- Down Migration
DROP VIEW matching.active_matches_v;
