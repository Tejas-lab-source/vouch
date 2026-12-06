-- Up Migration
-- Phase 19 (ADR 0074): a read-only, names-only published view for the Gossip identity filter.
-- It holds the display name and the college of active profiles and nothing else (no photos,
-- birth dates, bios or ids beyond the user id). Gossip never stores the names it reads.
CREATE VIEW profiles.gossip_names_v AS
  SELECT p.user_id, p.college_id, p.name
  FROM profiles.profiles p
  WHERE p.status = 'active' AND p.name IS NOT NULL;
GRANT SELECT ON profiles.gossip_names_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON profiles.gossip_names_v FROM vouch_profiles;

-- Down Migration
DROP VIEW profiles.gossip_names_v;
