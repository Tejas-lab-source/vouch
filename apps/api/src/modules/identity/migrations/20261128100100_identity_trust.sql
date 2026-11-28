-- Up Migration
-- Phase 15A, Stage 1 (ADRs 0029–0031).
-- How each account proved it is a student. Backfill: an account waiting for, or approved
-- through, an ID-card review is `id_card`; every other account signed up with a college email.
ALTER TABLE identity.users
  ADD COLUMN verification_method text NOT NULL DEFAULT 'college_email'
    CHECK (verification_method IN ('college_email', 'id_card'));
UPDATE identity.users u SET verification_method = 'id_card'
  WHERE u.status = 'pending_review'
     OR EXISTS (SELECT 1 FROM safety.verification_reviews v
                WHERE v.user_id = u.id AND v.status = 'approved');

-- Contact data (ADR 0030): the HMACs stay for uniqueness; encrypted copies are readable only
-- for login alerts, appeals and lawful requests, and every read is logged. One account per phone.
ALTER TABLE identity.users
  ADD COLUMN email_enc bytea,
  ADD COLUMN phone_hmac bytea UNIQUE CHECK (octet_length(phone_hmac) = 32),
  ADD COLUMN phone_enc bytea,
  ADD COLUMN phone_verified_at timestamptz,
  ADD COLUMN security_reverify_at timestamptz,
  ADD CONSTRAINT users_phone_pair CHECK ((phone_hmac IS NULL) = (phone_enc IS NULL));

-- New-device detection (ADR 0031): a hash of the client's installation id, never the id.
ALTER TABLE identity.devices
  ADD COLUMN install_hash bytea CHECK (octet_length(install_hash) = 32);
CREATE INDEX devices_user_install ON identity.devices (user_id, install_hash)
  WHERE install_hash IS NOT NULL;

-- Why a session ended, so the old device can be told (`signed_in_elsewhere`).
ALTER TABLE identity.auth_sessions
  ADD COLUMN revoked_reason text CHECK (revoked_reason IN ('rotated', 'signed_out',
    'signed_in_elsewhere', 'device_removed', 'reuse_detected', 'banned', 'deleted', 'security'));

-- Single-use security links ("this wasn't me"): only a hash of the token is stored.
CREATE TABLE identity.security_actions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES identity.users (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('not_me')),
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  device_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX security_actions_user ON identity.security_actions (user_id);
CREATE INDEX security_actions_expires ON identity.security_actions (expires_at);

-- Down Migration
DROP TABLE identity.security_actions;
ALTER TABLE identity.auth_sessions DROP COLUMN revoked_reason;
DROP INDEX identity.devices_user_install;
ALTER TABLE identity.devices DROP COLUMN install_hash;
ALTER TABLE identity.users DROP CONSTRAINT users_phone_pair,
  DROP COLUMN security_reverify_at, DROP COLUMN phone_verified_at, DROP COLUMN phone_enc,
  DROP COLUMN phone_hmac, DROP COLUMN email_enc, DROP COLUMN verification_method;
