-- Up Migration
-- Deleting an account frees its email at once (owner decision, 2026-12-12): the same person can
-- sign up again straight away with the same email. The email HMAC (never the address) moves
-- from the account to this list of deleted accounts, so a ban decided after the deletion can
-- still block that email (identity.banned_emails). No foreign key: the list outlives the
-- account row, which is purged later.
CREATE TABLE identity.deleted_accounts (
  user_id uuid PRIMARY KEY,
  email_hmac bytea NOT NULL CHECK (octet_length(email_hmac) = 32),
  phone_hmac bytea CHECK (octet_length(phone_hmac) = 32),
  deleted_at timestamptz NOT NULL
);
CREATE INDEX deleted_accounts_email_hmac ON identity.deleted_accounts (email_hmac);

ALTER TABLE identity.users ALTER COLUMN email_hmac DROP NOT NULL;

-- Accounts already deleted: move their email HMAC to the list, so they can sign up again now.
INSERT INTO identity.deleted_accounts (user_id, email_hmac, phone_hmac, deleted_at)
  SELECT id, email_hmac, phone_hmac, deleted_at FROM identity.users
  WHERE status = 'deleted' AND email_hmac IS NOT NULL
  ON CONFLICT (user_id) DO NOTHING;
UPDATE identity.users SET email_hmac = NULL, phone_hmac = NULL
  WHERE status = 'deleted';

-- Down Migration
UPDATE identity.users u SET email_hmac = d.email_hmac
  FROM identity.deleted_accounts d
  WHERE d.user_id = u.id AND u.email_hmac IS NULL
    AND NOT EXISTS (SELECT 1 FROM identity.users o WHERE o.email_hmac = d.email_hmac);
DELETE FROM identity.users WHERE email_hmac IS NULL;
ALTER TABLE identity.users ALTER COLUMN email_hmac SET NOT NULL;
DROP TABLE identity.deleted_accounts;
