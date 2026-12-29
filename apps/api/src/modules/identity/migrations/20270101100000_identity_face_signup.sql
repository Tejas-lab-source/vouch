-- Up Migration
-- Phase 30 (ADR 0139): a third verification method, `face` (any email, a verified phone and a
-- live face check). Expand-only: existing users keep their method, status and badges.
ALTER TABLE identity.users DROP CONSTRAINT users_verification_method_check;
ALTER TABLE identity.users ADD CONSTRAINT users_verification_method_check
  CHECK (verification_method IN ('college_email', 'id_card', 'face'));

-- Published view (ADR 0139): the one "student verified" rule for SQL readers (discovery, search,
-- events, clubs). A student is verified when active with a college email or an approved student
-- ID; a face account is not, until its student ID is approved (its method then becomes id_card).
CREATE VIEW identity.student_status_v AS
  SELECT id, verification_method,
         status = 'active' AND verification_method IN ('college_email', 'id_card')
           AS student_verified
  FROM identity.users
  WHERE deleted_at IS NULL;
GRANT SELECT ON identity.student_status_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON identity.student_status_v FROM vouch_identity;

-- Down Migration
-- Refuses while face accounts exist: narrowing the check would fail on them, and mapping them
-- to another method would give them a badge they did not earn.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM identity.users WHERE verification_method = 'face') THEN
    RAISE EXCEPTION 'face accounts exist; hide or delete them before rolling back Phase 30';
  END IF;
END;
$$;
DROP VIEW identity.student_status_v;
ALTER TABLE identity.users DROP CONSTRAINT users_verification_method_check;
ALTER TABLE identity.users ADD CONSTRAINT users_verification_method_check
  CHECK (verification_method IN ('college_email', 'id_card'));
