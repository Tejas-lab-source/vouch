-- Up Migration
-- Phase 19 (ADR 0072): the gossip module's role. It reads published views only
-- (profiles.gossip_names_v, safety.active_feature_restrictions_v) and owns schema gossip.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vouch_gossip') THEN
    CREATE ROLE vouch_gossip NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT;
  END IF;
END
$$;
GRANT vouch_views TO vouch_gossip;
-- (end of roles: scripts/backup.js prepareRestore runs the part above on a new instance)

-- Down Migration
REVOKE vouch_views FROM vouch_gossip;
DROP ROLE IF EXISTS vouch_gossip;
