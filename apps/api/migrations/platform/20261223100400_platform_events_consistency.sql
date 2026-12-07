-- Up Migration
-- Phase 23: the nightly consistency check (platform) looks for rows of deleted users in every
-- module's tables; it may read only the user id column of the events tables it checks.
GRANT USAGE ON SCHEMA events TO vouch_platform;
GRANT SELECT (user_id) ON events.hosts TO vouch_platform;
GRANT SELECT (user_id) ON events.host_applications TO vouch_platform;
GRANT SELECT (user_id) ON events.joins TO vouch_platform;
GRANT SELECT (user_id) ON events.settings TO vouch_platform;

-- Down Migration
REVOKE SELECT (user_id) ON events.settings FROM vouch_platform;
REVOKE SELECT (user_id) ON events.joins FROM vouch_platform;
REVOKE SELECT (user_id) ON events.host_applications FROM vouch_platform;
REVOKE SELECT (user_id) ON events.hosts FROM vouch_platform;
REVOKE USAGE ON SCHEMA events FROM vouch_platform;
