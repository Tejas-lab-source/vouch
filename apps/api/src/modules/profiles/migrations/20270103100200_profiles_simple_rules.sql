-- Up Migration
-- Phase 33 (Stage 3, `onboarding.simple.v1`): when a profile started being held to the simpler
-- rules (no bio or prompts needed). Set once and never cleared, so switching the flag off never
-- makes an active profile inactive again. NULL = today's rules.
ALTER TABLE profiles.profiles ADD COLUMN simple_rules_at timestamptz NULL;

-- The recheck job reads pending profiles that are not on the simple rules yet.
CREATE INDEX profiles_pending_not_simple_idx ON profiles.profiles (user_id)
  WHERE status = 'pending' AND simple_rules_at IS NULL;

-- Down Migration
DROP INDEX IF EXISTS profiles.profiles_pending_not_simple_idx;
ALTER TABLE profiles.profiles DROP COLUMN IF EXISTS simple_rules_at;
