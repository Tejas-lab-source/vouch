-- Up Migration
-- Phase 15A, Stage 5 (ADR 0036): lawful requests. An admin records the request; a different
-- admin must approve (LAWFUL_EXPORT_APPROVERS admins in all, the requester included). A legal
-- hold preserves the account's data from the moment the request is recorded.
CREATE TABLE admin.lawful_requests (
  id uuid PRIMARY KEY,
  subject_user_id uuid NOT NULL,
  authority text NOT NULL CHECK (char_length(authority) BETWEEN 1 AND 200),
  reference text NOT NULL CHECK (char_length(reference) BETWEEN 1 AND 100),
  legal_basis text NOT NULL CHECK (char_length(legal_basis) BETWEEN 1 AND 500),
  scope text[] NOT NULL CHECK (cardinality(scope) >= 1
    AND scope <@ ARRAY['account', 'contact', 'profile', 'activity', 'moderation']::text[]),
  requested_by uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'closed')),
  hold_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  closed_at timestamptz
);
CREATE INDEX lawful_requests_status ON admin.lawful_requests (status, created_at);

CREATE TABLE admin.lawful_approvals (
  request_id uuid NOT NULL REFERENCES admin.lawful_requests (id),
  admin_id uuid NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approve', 'reject')),
  note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 500),
  decided_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (request_id, admin_id)
);

-- Every disclosure, append-only (no update or delete, also not by the app's role).
CREATE TABLE admin.lawful_disclosures (
  id uuid PRIMARY KEY,
  request_id uuid NOT NULL REFERENCES admin.lawful_requests (id),
  watermark text NOT NULL CHECK (char_length(watermark) BETWEEN 1 AND 500),
  package_sha256 text NOT NULL CHECK (package_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL CHECK (expires_at > created_at)
);
REVOKE UPDATE, DELETE ON admin.lawful_disclosures FROM vouch_admin;
CREATE FUNCTION admin.lawful_disclosures_append_only() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'admin.lawful_disclosures is append-only';
END;
$$;
CREATE TRIGGER lawful_disclosures_append_only BEFORE UPDATE OR DELETE
  ON admin.lawful_disclosures FOR EACH ROW EXECUTE FUNCTION admin.lawful_disclosures_append_only();

-- The package itself, sealed (AES-256-GCM, ADR 0030), deleted when it expires (24 hours).
CREATE TABLE admin.lawful_packages (
  disclosure_id uuid PRIMARY KEY REFERENCES admin.lawful_disclosures (id),
  package_enc bytea NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX lawful_packages_expiry ON admin.lawful_packages (expires_at);

-- Down Migration
DROP TABLE admin.lawful_packages;
DROP TRIGGER lawful_disclosures_append_only ON admin.lawful_disclosures;
DROP TABLE admin.lawful_disclosures;
DROP FUNCTION admin.lawful_disclosures_append_only();
DROP TABLE admin.lawful_approvals;
DROP TABLE admin.lawful_requests;
