-- Up Migration
-- Phase 15B, Stage 0 (ADR 0041): a report can target a user (as before), a club post or a club.
-- Content reports name no user: the poster is anonymous, and the clubs module (the owner of
-- the content) applies "disable first" through the safety.contentDisable pipeline.
ALTER TABLE safety.reports
  ADD COLUMN target_type text NOT NULL DEFAULT 'user'
    CHECK (target_type IN ('user', 'post', 'club')),
  ADD COLUMN target_ref uuid;
ALTER TABLE safety.reports ALTER COLUMN target_id DROP NOT NULL;
ALTER TABLE safety.reports ADD CONSTRAINT reports_target_shape CHECK (
  (target_type = 'user' AND target_id IS NOT NULL AND target_ref IS NULL)
  OR (target_type IN ('post', 'club') AND target_id IS NULL AND target_ref IS NOT NULL)
);
ALTER TABLE safety.reports DROP CONSTRAINT reports_context_check;
ALTER TABLE safety.reports ADD CONSTRAINT reports_context_check
  CHECK (context IN ('profile', 'chat', 'post', 'club'));
CREATE INDEX reports_target_ref ON safety.reports (target_type, target_ref, created_at)
  WHERE target_ref IS NOT NULL;
-- A moderator can remove reported content outright (the owning module deletes it).
ALTER TABLE safety.reports DROP CONSTRAINT reports_resolution_check;
ALTER TABLE safety.reports ADD CONSTRAINT reports_resolution_check CHECK (
  resolution IN ('dismiss', 'warn', 'hide', 'unhide', 'ban', 'restore', 'request_verification',
    'remove')
);

-- Down Migration
-- Content reports cannot exist under the old shape: they are removed first.
DELETE FROM safety.reports WHERE target_type <> 'user';
ALTER TABLE safety.reports DROP CONSTRAINT reports_resolution_check;
ALTER TABLE safety.reports ADD CONSTRAINT reports_resolution_check CHECK (
  resolution IN ('dismiss', 'warn', 'hide', 'unhide', 'ban', 'restore', 'request_verification')
);
DROP INDEX safety.reports_target_ref;
ALTER TABLE safety.reports DROP CONSTRAINT reports_context_check;
ALTER TABLE safety.reports ADD CONSTRAINT reports_context_check
  CHECK (context IN ('profile', 'chat'));
ALTER TABLE safety.reports DROP CONSTRAINT reports_target_shape;
ALTER TABLE safety.reports ALTER COLUMN target_id SET NOT NULL;
ALTER TABLE safety.reports DROP COLUMN target_ref, DROP COLUMN target_type;
