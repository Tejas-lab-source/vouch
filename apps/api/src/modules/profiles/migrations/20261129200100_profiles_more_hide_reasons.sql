-- Up Migration
-- Phase 15A, Stage 5: two more reasons a profile is hidden. `reverification`: a student-ID
-- account withdrew its biometric consent and must verify again (ADR 0032). `account_deleted`:
-- the account was deleted under a legal hold, so erasure waits (ADR 0036).
ALTER TABLE profiles.profiles DROP CONSTRAINT profiles_hidden_reasons_check;
ALTER TABLE profiles.profiles ADD CONSTRAINT profiles_hidden_reasons_check
  CHECK (hidden_reasons <@ ARRAY['report', 'graduation', 'verification_request',
    'priority_report', 'reverification', 'account_deleted']::text[]);

-- Down Migration
UPDATE profiles.profiles
  SET hidden_reasons = array_remove(array_remove(hidden_reasons, 'reverification'), 'account_deleted');
ALTER TABLE profiles.profiles DROP CONSTRAINT profiles_hidden_reasons_check;
ALTER TABLE profiles.profiles ADD CONSTRAINT profiles_hidden_reasons_check
  CHECK (hidden_reasons <@ ARRAY['report', 'graduation', 'verification_request',
    'priority_report']::text[]);
