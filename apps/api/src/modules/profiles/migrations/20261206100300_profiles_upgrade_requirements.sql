-- Up Migration
-- Phase 16, Stage 1 (ADR 0051). THE ONE NON-ADDITIVE STEP of the phase: an active profile now
-- also needs `looking_for`, a bio of 30 or more characters and 3 or more interests (the
-- fourth requirement, 1 prompt, is checked by the use case: prompts live in profile_sections).
-- Vouch has no production users, so this applies to everyone. Order matters, and every step
-- is safe to run again:
--   1. allow the new reason 'profile_upgrade' (a marker on a pending profile that was active),
--   2. move active profiles that lack the new requirements to pending, with the marker, and
--      clear their onboarding completion so the "Complete your profile" screen asks for it,
--   3. only then tighten the check, so no existing row can violate it.
ALTER TABLE profiles.profiles DROP CONSTRAINT IF EXISTS profiles_hidden_reasons_check;
ALTER TABLE profiles.profiles ADD CONSTRAINT profiles_hidden_reasons_check
  CHECK (hidden_reasons <@ ARRAY['report', 'graduation', 'verification_request',
    'priority_report', 'reverification', 'account_deleted', 'profile_upgrade']::text[]);

UPDATE profiles.profiles p
  SET status = 'pending',
      hidden_reasons = ARRAY['profile_upgrade']::text[],
      onboarding_completed_at = NULL,
      updated_at = now()
  WHERE p.status = 'active'
    AND (p.looking_for IS NULL
      OR p.bio IS NULL OR char_length(p.bio) < 30
      OR cardinality(p.interests) < 3
      -- the prompts requirement: no 'prompts' section with at least one answer
      OR NOT EXISTS (
        SELECT 1 FROM profiles.profile_sections s
        WHERE s.user_id = p.user_id AND s.type = 'prompts'
          AND jsonb_array_length(s.data -> 'items') >= 1));

ALTER TABLE profiles.profiles DROP CONSTRAINT IF EXISTS profiles_active_complete;
ALTER TABLE profiles.profiles ADD CONSTRAINT profiles_active_complete CHECK (
  status <> 'active'
  OR (name IS NOT NULL AND gender IS NOT NULL AND cardinality(interested_in) > 0
    AND looking_for IS NOT NULL AND bio IS NOT NULL AND char_length(bio) >= 30
    AND cardinality(interests) >= 3)
);

-- Down Migration
ALTER TABLE profiles.profiles DROP CONSTRAINT profiles_active_complete;
ALTER TABLE profiles.profiles ADD CONSTRAINT profiles_active_complete CHECK (
  status <> 'active'
  OR (name IS NOT NULL AND gender IS NOT NULL AND cardinality(interested_in) > 0)
);
UPDATE profiles.profiles SET hidden_reasons = array_remove(hidden_reasons, 'profile_upgrade');
ALTER TABLE profiles.profiles DROP CONSTRAINT profiles_hidden_reasons_check;
ALTER TABLE profiles.profiles ADD CONSTRAINT profiles_hidden_reasons_check
  CHECK (hidden_reasons <@ ARRAY['report', 'graduation', 'verification_request',
    'priority_report', 'reverification', 'account_deleted']::text[]);
