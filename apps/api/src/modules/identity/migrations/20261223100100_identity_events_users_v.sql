-- Up Migration
-- Phase 23 (ADR 0105): the facts host eligibility needs about an account: its public id, college,
-- age of the account, whether it is active, and whether the phone is verified. No email, phone or
-- birth date.
CREATE VIEW identity.events_users_v AS
  SELECT id, public_id, college_id, created_at, status = 'active' AS active,
         phone_verified_at IS NOT NULL AS phone_verified
  FROM identity.users
  WHERE deleted_at IS NULL;
GRANT SELECT ON identity.events_users_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON identity.events_users_v FROM vouch_identity;

-- Down Migration
DROP VIEW identity.events_users_v;
