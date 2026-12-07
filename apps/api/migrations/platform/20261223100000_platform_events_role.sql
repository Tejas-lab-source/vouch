-- Up Migration
-- Phase 23 (ADR 0103): the events module's role. It reads published views only.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vouch_events') THEN
    CREATE ROLE vouch_events NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT;
  END IF;
END
$$;
GRANT vouch_views TO vouch_events;
-- (end of roles: scripts/backup.js prepareRestore runs the part above on a new instance)

-- Down Migration
REVOKE vouch_views FROM vouch_events;
DROP ROLE IF EXISTS vouch_events;
