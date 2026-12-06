-- Up Migration
-- Phase 18 (ADR 0065): the radar module's role. It reads published views only (profiles.candidates_v
-- for the user's campus cluster, safety.active_feature_restrictions_v) and owns schema radar.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vouch_radar') THEN
    CREATE ROLE vouch_radar NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT;
  END IF;
END
$$;
GRANT vouch_views TO vouch_radar;
-- (end of roles: scripts/backup.js prepareRestore runs the part above on a new instance)

-- Down Migration
REVOKE vouch_views FROM vouch_radar;
DROP ROLE IF EXISTS vouch_radar;
