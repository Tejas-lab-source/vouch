-- Up Migration
-- Phase 33 (Stage 5, `likes.target.v1`): a like can point at one photo or one prompt answer of
-- the person liked. `photo:<media photo id>` or `prompt:<prompt id>`; never free text. It is
-- shown to the person liked only after a mutual match, and goes with the like (deleted with it,
-- including on account deletion).
ALTER TABLE matching.swipes ADD COLUMN liked_item text NULL
  CONSTRAINT swipes_liked_item_shape
  CHECK (liked_item IS NULL OR liked_item ~ '^(photo|prompt):[A-Za-z0-9_-]{1,64}$');

-- Down Migration
ALTER TABLE matching.swipes DROP COLUMN IF EXISTS liked_item;
