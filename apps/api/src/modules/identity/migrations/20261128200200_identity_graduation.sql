-- Up Migration
-- Phase 15A, Stage 2 (ADR 0038): graduation re-verification for college-email accounts.
-- `ok` → `due_soon` (GRADUATION_REMINDER_DAYS before GRADUATION_DATE of grad_year) → `lapsed`
-- (the profile is hidden) → `ok` again after a college-email code with a later grad year.
ALTER TABLE identity.users
  ADD COLUMN graduation_status text NOT NULL DEFAULT 'ok'
    CHECK (graduation_status IN ('ok', 'due_soon', 'lapsed')),
  ADD COLUMN graduation_verified_at timestamptz;
CREATE INDEX users_graduation ON identity.users (grad_year)
  WHERE verification_method = 'college_email' AND status = 'active';

-- Down Migration
DROP INDEX identity.users_graduation;
ALTER TABLE identity.users DROP COLUMN graduation_verified_at, DROP COLUMN graduation_status;
