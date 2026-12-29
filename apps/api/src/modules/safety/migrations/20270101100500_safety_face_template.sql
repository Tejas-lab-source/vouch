-- Up Migration
-- Phase 30 (ADR 0140, owner fix 1): the face template of an automatically approved face sign-up
-- is saved durably before the account is activated. `pending` → saved (the account is then
-- activated through `verification.face_passed.v1`) or, after repeated provider failures,
-- `failed` (staff are alerted and can retry). The sealed frame is kept until the template is
-- saved. `template_error` holds an error name only, never personal data.
ALTER TABLE safety.face_checks
  ADD COLUMN template_status text CHECK (template_status IN ('pending', 'saved', 'failed')),
  ADD COLUMN template_attempts integer NOT NULL DEFAULT 0 CHECK (template_attempts >= 0),
  ADD COLUMN template_next_at timestamptz,
  ADD COLUMN template_error text CHECK (char_length(template_error) <= 200);
CREATE INDEX face_checks_template_due ON safety.face_checks (template_next_at)
  WHERE template_status IN ('pending', 'failed');

-- Down Migration
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM safety.face_checks WHERE template_status IN ('pending', 'failed')) THEN
    RAISE EXCEPTION 'face templates are still being saved; finish them before rolling back';
  END IF;
END;
$$;
DROP INDEX safety.face_checks_template_due;
ALTER TABLE safety.face_checks
  DROP COLUMN template_error,
  DROP COLUMN template_next_at,
  DROP COLUMN template_attempts,
  DROP COLUMN template_status;
