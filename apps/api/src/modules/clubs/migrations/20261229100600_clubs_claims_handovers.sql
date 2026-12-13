-- Up Migration
-- Phase 26 (stage E): claims and handovers.
-- A claim is a Phase 15B access request (kind 'claim') for an unclaimed club: the same captcha,
-- guidelines, sealed coordinator and sealed proof, decided by staff. For a claim the proof image
-- is required and the club link optional (owner). `note` is the claimant's short text proof; it
-- goes with the proof when the evidence is purged.
ALTER TABLE clubs.access_requests DROP CONSTRAINT access_requests_kind_check;
ALTER TABLE clubs.access_requests ADD CONSTRAINT access_requests_kind_check
  CHECK (kind IN ('new', 'renewal', 'claim'));
ALTER TABLE clubs.access_requests ALTER COLUMN club_link DROP NOT NULL;
ALTER TABLE clubs.access_requests
  ADD CONSTRAINT access_requests_link_unless_claim CHECK (kind = 'claim' OR club_link IS NOT NULL),
  ADD CONSTRAINT access_requests_claim_has_club CHECK (kind <> 'claim' OR club_id IS NOT NULL),
  ADD COLUMN note text CHECK (char_length(note) <= 500);

-- A handover: a club admin nominates one of the club's editors (owner) to become an admin;
-- staff decide. The outgoing admin chose to stay as an editor or to leave.
CREATE TABLE clubs.handovers (
  id uuid PRIMARY KEY,
  club_id uuid NOT NULL REFERENCES clubs.clubs (id),
  from_user_id uuid NOT NULL,
  to_user_id uuid NOT NULL,
  outgoing text NOT NULL CHECK (outgoing IN ('editor', 'leave')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  decision_reason text CHECK (char_length(decision_reason) <= 500),
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_user_id <> to_user_id),
  CHECK ((status = 'pending') = (decided_at IS NULL))
);
CREATE UNIQUE INDEX handovers_one_open ON clubs.handovers (club_id) WHERE status = 'pending';
CREATE INDEX handovers_queue ON clubs.handovers (status, created_at);

-- Down Migration
DROP TABLE clubs.handovers;
-- Claims become Phase 15B requests for an existing club; a claim without a link gets a
-- placeholder so the 15B NOT NULL holds (no row is removed).
ALTER TABLE clubs.access_requests DROP CONSTRAINT access_requests_claim_has_club;
ALTER TABLE clubs.access_requests DROP CONSTRAINT access_requests_link_unless_claim;
ALTER TABLE clubs.access_requests DROP COLUMN note;
UPDATE clubs.access_requests SET club_link = 'https://vouch.invalid/claim'
  WHERE club_link IS NULL;
ALTER TABLE clubs.access_requests ALTER COLUMN club_link SET NOT NULL;
UPDATE clubs.access_requests SET kind = 'new' WHERE kind = 'claim';
ALTER TABLE clubs.access_requests DROP CONSTRAINT access_requests_kind_check;
ALTER TABLE clubs.access_requests ADD CONSTRAINT access_requests_kind_check
  CHECK (kind IN ('new', 'renewal'));
