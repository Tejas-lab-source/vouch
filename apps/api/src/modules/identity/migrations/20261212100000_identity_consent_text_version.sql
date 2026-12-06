-- Up Migration
-- Phase 18 (ADR 0070): a consent can name the text version it was given for. Vouch Radar has its
-- own versioned consent, separate from the privacy notice version. Nullable: older rows have none.
ALTER TABLE identity.consents ADD COLUMN text_version text;

-- Down Migration
ALTER TABLE identity.consents DROP COLUMN text_version;
