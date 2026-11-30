-- Up Migration
-- Phase 15A, Stage 5.
-- A review approved before the student withdrew the biometric consent (ADR 0032).
ALTER TABLE safety.verification_reviews DROP CONSTRAINT verification_reviews_status_check;
ALTER TABLE safety.verification_reviews ADD CONSTRAINT verification_reviews_status_check
  CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn'));

-- Grievances and takedown requests from the public form (ADR 0037). The contact email is
-- stored sealed (AES-256-GCM, ADR 0030) and opened only to reply; its HMAC rate-limits abuse.
CREATE TABLE safety.grievances (
  id uuid PRIMARY KEY,
  reference text NOT NULL UNIQUE CHECK (reference ~ '^G-[A-Z0-9]{8}$'),
  kind text NOT NULL CHECK (kind IN ('intimate_image', 'impersonation', 'takedown_order',
    'urgent', 'privacy', 'account', 'other')),
  target_user_id uuid,
  target_text text CHECK (char_length(target_text) <= 300),
  description text NOT NULL CHECK (char_length(description) BETWEEN 10 AND 4000),
  order_reference text CHECK (char_length(order_reference) <= 200),
  contact_name text CHECK (char_length(contact_name) <= 100),
  contact_email_enc bytea NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'rejected')),
  ack_due_at timestamptz NOT NULL,
  resolve_due_at timestamptz NOT NULL,
  acknowledged_at timestamptz,
  resolved_at timestamptz,
  resolved_by uuid,
  resolution_note text CHECK (char_length(resolution_note) <= 1000),
  report_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'open') = (resolved_at IS NULL))
);
CREATE INDEX grievances_open ON safety.grievances (resolve_due_at) WHERE status = 'open';
CREATE INDEX grievances_closed ON safety.grievances (resolved_at) WHERE status <> 'open';

-- Down Migration
DROP TABLE safety.grievances;
UPDATE safety.verification_reviews SET status = 'rejected' WHERE status = 'withdrawn';
ALTER TABLE safety.verification_reviews DROP CONSTRAINT verification_reviews_status_check;
ALTER TABLE safety.verification_reviews ADD CONSTRAINT verification_reviews_status_check
  CHECK (status IN ('pending', 'approved', 'rejected'));
