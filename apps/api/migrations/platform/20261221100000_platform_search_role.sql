-- Up Migration
-- Phase 21 (ADR 0094): the search module's role and the three trusted contrib extensions that
-- name matching needs. They are on Render Postgres' supported list and usable by the database
-- owner (trusted since PG 13). The role reads published views only.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS fuzzystrmatch;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vouch_search') THEN
    CREATE ROLE vouch_search NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT;
  END IF;
END
$$;
GRANT vouch_views TO vouch_search;
-- (end of roles: scripts/backup.js prepareRestore runs the part above on a new instance)

-- Down Migration
REVOKE vouch_views FROM vouch_search;
DROP ROLE IF EXISTS vouch_search;
