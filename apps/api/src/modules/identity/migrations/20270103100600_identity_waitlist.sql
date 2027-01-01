-- Up Migration
-- Phase 33, Stage 6 (launch.waitlist.v1): people at colleges that are not open yet leave an
-- email address, with consent. Email only: no name, phone or device. The address is sealed
-- (AES-GCM, as identity.users.email_enc) and found by its HMAC; the domain is kept in plain text
-- to count demand per college. `marketing` is false unless the person ticked it. A removal code
-- (hashed) lets them delete the entry; the retention job deletes entries after 365 days and when
-- the address signs up.
CREATE TABLE identity.waitlist (
  email_hmac bytea PRIMARY KEY CHECK (octet_length(email_hmac) = 32),
  email_enc bytea NOT NULL,
  domain text NOT NULL CHECK (char_length(domain) BETWEEN 3 AND 253),
  marketing boolean NOT NULL DEFAULT false,
  consent_version text NOT NULL CHECK (char_length(consent_version) BETWEEN 1 AND 40),
  remove_hash bytea NOT NULL CHECK (octet_length(remove_hash) = 32),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX waitlist_domain ON identity.waitlist (domain);
CREATE INDEX waitlist_created ON identity.waitlist (created_at);

-- Down Migration
DROP TABLE identity.waitlist;
