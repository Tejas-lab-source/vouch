-- Up Migration
-- Phase 30 (ADR 0141, owner decisions D6 and 3). Expand-only. When a face-verified account's
-- student ID is approved (method `id_card`), the graduation lapse applies to it, as to a
-- college-email account. Other student-ID accounts keep today's rule (no lapse); this column
-- tells them apart.
ALTER TABLE identity.users ADD COLUMN face_upgraded_at timestamptz;

-- Down Migration
ALTER TABLE identity.users DROP COLUMN face_upgraded_at;
