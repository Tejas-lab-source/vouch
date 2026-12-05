-- Up Migration
-- Phase 16 (ADR 0054): discovery keeps the interaction rows of people under a legal hold past
-- their normal retention. It learns who they are through this published view (ids only).
CREATE VIEW identity.held_users_v AS
  SELECT DISTINCT user_id FROM identity.legal_holds WHERE released_at IS NULL;
GRANT SELECT ON identity.held_users_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON identity.held_users_v FROM vouch_identity;

-- Down Migration
DROP VIEW identity.held_users_v;
