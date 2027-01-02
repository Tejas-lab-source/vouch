-- Up Migration
-- Phase 33 (stage 1): pushes that could not be turned off before (graduation reminder, missing
-- cover photo, club updates) get one switch, "Other updates", off by default. Security and safety
-- notices still cannot be turned off. The likes digest is now off by default for people who never
-- saved their preferences; saved choices are kept.
ALTER TABLE notifications.prefs ADD COLUMN push_updates boolean NOT NULL DEFAULT false;

-- Down Migration
ALTER TABLE notifications.prefs DROP COLUMN IF EXISTS push_updates;
