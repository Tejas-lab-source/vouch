-- Up Migration
-- Phase 21: the nightly consistency check (platform) looks for rows of deleted users in every
-- module's tables; it may read only the user id column of the search tables.
GRANT USAGE ON SCHEMA search TO vouch_platform;
GRANT SELECT (user_id) ON search.settings TO vouch_platform;
GRANT SELECT (user_id) ON search.activity TO vouch_platform;
GRANT SELECT (user_id) ON search.anomalies TO vouch_platform;

-- Down Migration
REVOKE SELECT (user_id) ON search.anomalies FROM vouch_platform;
REVOKE SELECT (user_id) ON search.activity FROM vouch_platform;
REVOKE SELECT (user_id) ON search.settings FROM vouch_platform;
REVOKE USAGE ON SCHEMA search FROM vouch_platform;
