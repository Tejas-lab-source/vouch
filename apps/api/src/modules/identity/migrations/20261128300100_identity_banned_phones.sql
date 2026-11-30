-- Up Migration
-- Phase 15A (ADRs 0030, 0032): ban evasion by phone. Like banned_emails, the phone HMAC of a
-- banned Path 2 account is kept while the ban lasts, even after the account is erased.
CREATE TABLE identity.banned_phones (
  ban_id uuid PRIMARY KEY,
  phone_hmac bytea NOT NULL CHECK (octet_length(phone_hmac) = 32),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX banned_phones_hmac ON identity.banned_phones (phone_hmac);
CREATE INDEX banned_phones_expires_at ON identity.banned_phones (expires_at)
  WHERE expires_at IS NOT NULL;

-- Down Migration
DROP TABLE identity.banned_phones;
