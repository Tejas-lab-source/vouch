-- Up Migration
-- Phase 15A, owner fixes (ADR 0035, ADR 0032).
-- 1. A moderator's request for a face check is never matched against the profile photos.
--    A Path 1 account's passed liveness check waits for a moderator, who compares the sealed
--    best frame with the profile photos by eye ('in_review'), then passes or fails it.
ALTER TABLE safety.verification_requests DROP CONSTRAINT verification_requests_status_check;
ALTER TABLE safety.verification_requests ADD CONSTRAINT verification_requests_status_check
  CHECK (status IN ('open', 'in_review', 'passed', 'failed', 'expired'));
DROP INDEX safety.verification_requests_one_open;
CREATE UNIQUE INDEX verification_requests_one_open ON safety.verification_requests (user_id)
  WHERE status IN ('open', 'in_review');
-- 'path2': matched automatically against the sealed reference photo; 'path1': a moderator.
ALTER TABLE safety.verification_requests
  ADD COLUMN match_path text CHECK (match_path IS NULL OR match_path IN ('path1', 'path2')),
  ADD COLUMN decided_by uuid,
  ADD COLUMN decision_note text CHECK (decision_note IS NULL OR char_length(decision_note) <= 500);

-- 2. A Path 2 sign-up whose face matches a banned account is approved only with an explicit,
--    written override (never rejected automatically: twins and false matches).
ALTER TABLE safety.verification_reviews
  ADD COLUMN ban_evasion_override_by uuid,
  ADD COLUMN ban_evasion_override_reason text CHECK (
    ban_evasion_override_reason IS NULL OR char_length(ban_evasion_override_reason) BETWEEN 1 AND 500
  );

-- Down Migration
ALTER TABLE safety.verification_reviews
  DROP COLUMN ban_evasion_override_reason,
  DROP COLUMN ban_evasion_override_by;
UPDATE safety.verification_requests SET status = 'open' WHERE status = 'in_review';
ALTER TABLE safety.verification_requests
  DROP COLUMN decision_note,
  DROP COLUMN decided_by,
  DROP COLUMN match_path;
DROP INDEX safety.verification_requests_one_open;
CREATE UNIQUE INDEX verification_requests_one_open ON safety.verification_requests (user_id)
  WHERE status = 'open';
ALTER TABLE safety.verification_requests DROP CONSTRAINT verification_requests_status_check;
ALTER TABLE safety.verification_requests ADD CONSTRAINT verification_requests_status_check
  CHECK (status IN ('open', 'passed', 'failed', 'expired'));
