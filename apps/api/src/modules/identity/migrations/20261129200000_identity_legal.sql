-- Up Migration
-- Phase 15A, Stage 5 (ADR 0036): legal holds. While a hold is active the account's erasure is
-- deferred (not skipped): deleting the account signs it out and hides it at once, and erasure
-- starts when the last hold is released.
CREATE TABLE identity.legal_holds (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES identity.users (id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  reference text CHECK (char_length(reference) <= 100),
  placed_by uuid NOT NULL,
  placed_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  released_by uuid,
  CHECK ((released_at IS NULL) = (released_by IS NULL))
);
CREATE INDEX legal_holds_active ON identity.legal_holds (user_id) WHERE released_at IS NULL;

ALTER TABLE identity.users ADD COLUMN erasure_deferred_at timestamptz;

-- Contact data of deleted accounts, kept encrypted for LEGAL_RETENTION_DAYS (IT Rules 2021,
-- rule 3(1)(h): 180 days; lawyer to confirm), then purged. Only a lawful request reads it.
CREATE TABLE identity.retained_contacts (
  user_id uuid PRIMARY KEY,
  email_enc bytea,
  phone_enc bytea,
  deleted_at timestamptz NOT NULL,
  purge_after timestamptz NOT NULL
);
CREATE INDEX retained_contacts_purge ON identity.retained_contacts (purge_after);

-- A sign-in session can now end because the student withdrew the biometric consent.
ALTER TABLE identity.auth_sessions DROP CONSTRAINT auth_sessions_revoked_reason_check;
ALTER TABLE identity.auth_sessions ADD CONSTRAINT auth_sessions_revoked_reason_check
  CHECK (revoked_reason IN ('rotated', 'signed_out', 'signed_in_elsewhere', 'device_removed',
    'reuse_detected', 'banned', 'deleted', 'security', 'reverify'));

-- Down Migration
UPDATE identity.auth_sessions SET revoked_reason = 'security' WHERE revoked_reason = 'reverify';
ALTER TABLE identity.auth_sessions DROP CONSTRAINT auth_sessions_revoked_reason_check;
ALTER TABLE identity.auth_sessions ADD CONSTRAINT auth_sessions_revoked_reason_check
  CHECK (revoked_reason IN ('rotated', 'signed_out', 'signed_in_elsewhere', 'device_removed',
    'reuse_detected', 'banned', 'deleted', 'security'));
DROP TABLE identity.retained_contacts;
ALTER TABLE identity.users DROP COLUMN erasure_deferred_at;
DROP TABLE identity.legal_holds;
