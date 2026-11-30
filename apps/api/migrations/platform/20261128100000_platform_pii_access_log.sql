-- Up Migration
-- Phase 15A (ADR 0030): every decryption of personal data (contact data, verification images)
-- is logged here, in the transaction that needed it. Append-only: updates are refused, and a
-- row can be deleted only by the retention job once it is two years old.
CREATE TABLE platform.pii_access_log (
  id bigserial PRIMARY KEY,
  subject_id uuid NOT NULL,
  data_kind text NOT NULL CHECK (data_kind ~ '^[a-z][a-z_.]{0,39}$'),
  purpose text NOT NULL CHECK (purpose IN ('login_alert', 'appeal', 'lawful_request', 'grievance',
    'verification_review', 'face_match', 'security_notice', 'user_export')),
  actor_type text NOT NULL CHECK (actor_type IN ('system', 'staff', 'user')),
  actor_id uuid,
  reference text CHECK (char_length(reference) <= 200),
  accessed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pii_access_log_subject ON platform.pii_access_log (subject_id, accessed_at);
CREATE INDEX pii_access_log_accessed ON platform.pii_access_log (accessed_at);

CREATE FUNCTION platform.pii_access_log_append_only() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.accessed_at < now() - interval '2 years' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'platform.pii_access_log is append-only';
END;
$$;
CREATE TRIGGER pii_access_log_append_only BEFORE UPDATE OR DELETE ON platform.pii_access_log
  FOR EACH ROW EXECUTE FUNCTION platform.pii_access_log_append_only();

GRANT INSERT ON platform.pii_access_log TO vouch_identity, vouch_safety, vouch_admin,
  vouch_notifications;
GRANT USAGE ON SEQUENCE platform.pii_access_log_id_seq TO vouch_identity, vouch_safety,
  vouch_admin, vouch_notifications;
GRANT SELECT ON platform.pii_access_log TO vouch_admin, vouch_safety;

-- Down Migration
DROP TABLE platform.pii_access_log;
DROP FUNCTION platform.pii_access_log_append_only();
