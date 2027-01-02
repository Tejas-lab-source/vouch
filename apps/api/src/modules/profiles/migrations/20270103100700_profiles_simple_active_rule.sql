-- Up Migration
-- Phase 33, Stage 8 (found by the end-to-end journey): the database rule for an active profile
-- still required a bio of 30+ characters, so a profile on the simple rules (bio optional,
-- `simple_rules_at` set) failed to go live with a server error. The bio part now applies only to
-- profiles on the old rules; everything else (name, gender, who to meet, looking for, three
-- interests) is still required of every active profile. Existing rows are unaffected (the new rule
-- is weaker), so no account changes status.
ALTER TABLE profiles.profiles DROP CONSTRAINT profiles_active_complete;
ALTER TABLE profiles.profiles ADD CONSTRAINT profiles_active_complete CHECK (
  status <> 'active'
  OR (name IS NOT NULL AND gender IS NOT NULL AND cardinality(interested_in) > 0
    AND looking_for IS NOT NULL AND cardinality(interests) >= 3
    AND (simple_rules_at IS NOT NULL OR (bio IS NOT NULL AND char_length(bio) >= 30)))
);

-- Down Migration
-- Back to the old rule without touching any row: NOT VALID keeps simple profiles that are already
-- active as they are (nobody is made inactive by a rollback); new writes follow the old rule.
ALTER TABLE profiles.profiles DROP CONSTRAINT profiles_active_complete;
ALTER TABLE profiles.profiles ADD CONSTRAINT profiles_active_complete CHECK (
  status <> 'active'
  OR (name IS NOT NULL AND gender IS NOT NULL AND cardinality(interested_in) > 0
    AND looking_for IS NOT NULL AND bio IS NOT NULL AND char_length(bio) >= 30
    AND cardinality(interests) >= 3)
) NOT VALID;
