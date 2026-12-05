-- Up Migration
-- Phase 17 follow-up: a published view of bans that have not been lifted, so the deck's read path
-- can check "is anyone on this page banned?" in the same statement as every other safety rule
-- (one transaction instead of one per rule). The reader still compares `expires_at` with its own
-- clock, as `safety.bans` readers always have.
CREATE VIEW safety.active_bans_v AS
  SELECT user_id, expires_at FROM safety.bans WHERE lifted_at IS NULL;
GRANT SELECT ON safety.active_bans_v TO vouch_views;
-- Published views are read-only for everyone, including the owning module.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON safety.active_bans_v FROM vouch_safety;

-- Down Migration
DROP VIEW safety.active_bans_v;
