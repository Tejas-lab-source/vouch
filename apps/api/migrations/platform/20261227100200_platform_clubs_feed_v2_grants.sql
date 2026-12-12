-- Up Migration
-- Phase 25: the nightly consistency check reads only the user id of the new clubs tables.
GRANT SELECT (user_id) ON clubs.post_likes TO vouch_platform;
GRANT SELECT (user_id) ON clubs.post_saves TO vouch_platform;
GRANT SELECT (user_id) ON clubs.follows TO vouch_platform;

-- Down Migration
REVOKE SELECT (user_id) ON clubs.follows FROM vouch_platform;
REVOKE SELECT (user_id) ON clubs.post_saves FROM vouch_platform;
REVOKE SELECT (user_id) ON clubs.post_likes FROM vouch_platform;
