-- Up Migration
-- Phase 21 (ADR 0089): the facts People Search needs about an active account: its public id,
-- college and graduation year. No email, birth date or status detail.
CREATE VIEW identity.search_users_v AS
  SELECT id, public_id, college_id, grad_year
  FROM identity.users
  WHERE status = 'active' AND deleted_at IS NULL;
GRANT SELECT ON identity.search_users_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON identity.search_users_v FROM vouch_identity;

-- Down Migration
DROP VIEW identity.search_users_v;
