-- Up Migration
-- Phase 30 (ADRs 0140, 0141): face sign-ups and student-ID upgrades.
-- Reviews: `face` (a face sign-up held for a person: possible duplicate, banned face, estimated
-- under age, or no age estimate) and `face_upgrade` (an active face account's student ID; the
-- moderator confirms the college on the ID). The reason is shown to staff only.
ALTER TABLE safety.verification_reviews DROP CONSTRAINT verification_reviews_path_check;
ALTER TABLE safety.verification_reviews ADD CONSTRAINT verification_reviews_path_check
  CHECK (path IN ('id_card', 'path2', 'face', 'face_upgrade'));
ALTER TABLE safety.verification_reviews
  ADD COLUMN review_reason text
    CHECK (review_reason IN ('duplicate', 'banned_face', 'under_age', 'age_unavailable')),
  ADD COLUMN confirmed_college_id uuid;

-- Face checks: how a passed sign-up check was decided. Provider errors (failure `provider`) do
-- not use up the daily attempts but count towards the daily sessions (owner correction A5).
ALTER TABLE safety.face_checks
  ADD COLUMN decision text CHECK (decision IN ('auto_approved', 'manual_review')),
  ADD COLUMN review_reason text
    CHECK (review_reason IN ('duplicate', 'banned_face', 'under_age', 'age_unavailable'));

-- Down Migration
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM safety.verification_reviews WHERE path IN ('face', 'face_upgrade')) THEN
    RAISE EXCEPTION 'face reviews exist; resolve them before rolling back Phase 30';
  END IF;
END;
$$;
ALTER TABLE safety.face_checks DROP COLUMN review_reason, DROP COLUMN decision;
ALTER TABLE safety.verification_reviews DROP COLUMN confirmed_college_id, DROP COLUMN review_reason;
ALTER TABLE safety.verification_reviews DROP CONSTRAINT verification_reviews_path_check;
ALTER TABLE safety.verification_reviews ADD CONSTRAINT verification_reviews_path_check
  CHECK (path IN ('id_card', 'path2'));
