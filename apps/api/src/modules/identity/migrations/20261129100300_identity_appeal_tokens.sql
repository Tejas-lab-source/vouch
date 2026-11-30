-- Up Migration
-- Phase 15A (ADR 0035): appeal-only tokens. A banned account that proves its email gets a
-- 30-minute token usable only to appeal or check the appeal (hash stored, never the token).
CREATE TABLE identity.appeal_tokens (
  token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
  user_id uuid NOT NULL REFERENCES identity.users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX appeal_tokens_user ON identity.appeal_tokens (user_id);
CREATE INDEX appeal_tokens_expires ON identity.appeal_tokens (expires_at);

-- Down Migration
DROP TABLE identity.appeal_tokens;
