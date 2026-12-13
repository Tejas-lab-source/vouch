-- Up Migration
-- Phase 26 (stage D): a club admin adds an editor with a one-time invite code (owner decision:
-- no lookup by email or id, so nobody can probe who has an account). Only a hash of the code is
-- stored. The editor's access is an ordinary grant (role 'editor'), yearly like every grant.
CREATE TABLE clubs.member_invites (
  id uuid PRIMARY KEY,
  club_id uuid NOT NULL REFERENCES clubs.clubs (id),
  code_hash text NOT NULL UNIQUE,
  title text CHECK (char_length(title) <= 60),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_by uuid,
  used_at timestamptz,
  revoked_at timestamptz,
  CHECK (expires_at > created_at),
  CHECK ((used_by IS NULL) = (used_at IS NULL))
);
CREATE INDEX member_invites_open ON clubs.member_invites (club_id)
  WHERE used_at IS NULL AND revoked_at IS NULL;

-- Down Migration
DROP TABLE clubs.member_invites;
