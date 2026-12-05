-- Up Migration
-- Phase 16, Stage 1 (ADR 0053). Onboarding state moves from the device to the server, so a
-- student can resume on another device. Profiles that are already active count as onboarded.
ALTER TABLE profiles.profiles
  ADD COLUMN onboarding_step smallint NOT NULL DEFAULT 0
    CHECK (onboarding_step BETWEEN 0 AND 12),
  ADD COLUMN onboarding_completed_at timestamptz;
UPDATE profiles.profiles
  SET onboarding_step = 12, onboarding_completed_at = updated_at
  WHERE status = 'active' AND onboarding_completed_at IS NULL;

-- Down Migration
ALTER TABLE profiles.profiles DROP COLUMN onboarding_completed_at, DROP COLUMN onboarding_step;
