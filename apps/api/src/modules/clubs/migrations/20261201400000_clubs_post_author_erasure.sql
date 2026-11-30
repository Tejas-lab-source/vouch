-- Up Migration
-- Phase 15B, Stage 2 (ADR 0044): when an account is deleted, its posts stay as the club's posts,
-- but the link to the person is erased: the author and editor ids become the "erased" id
-- 00000000-0000-0000-0000-000000000000. The edit history stays append-only otherwise: only the
-- editor column may be updated.
GRANT UPDATE (editor_user_id) ON clubs.post_edits TO vouch_clubs;
-- When the poster last edited the post (shown as "edited"; status changes do not count).
ALTER TABLE clubs.posts ADD COLUMN edited_at timestamptz;

-- Down Migration
ALTER TABLE clubs.posts DROP COLUMN edited_at;
REVOKE UPDATE (editor_user_id) ON clubs.post_edits FROM vouch_clubs;
