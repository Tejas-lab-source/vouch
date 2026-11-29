-- Up Migration
-- Phase 15A, Stage 4 (ADRs 0033–0035): report categories and priority, "disable first",
-- false-report tracking, chat-scanning flags, warnings, appeals and verification requests.

ALTER TABLE safety.reports
  ADD COLUMN category text CHECK (category ~ '^[a-z_]{2,40}$'),
  ADD COLUMN priority text NOT NULL DEFAULT 'standard'
    CHECK (priority IN ('ncii', 'urgent', 'priority', 'standard')),
  ADD COLUMN via text NOT NULL DEFAULT 'app' CHECK (via IN ('app', 'public_form', 'chat_scan')),
  ADD COLUMN sla_due_at timestamptz,
  ADD COLUMN reviewed_at timestamptz,
  -- When the reported content was disabled automatically (NCII: disable first, review after).
  ADD COLUMN content_disabled_at timestamptz,
  ADD COLUMN photo_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN message_seqs bigint[] NOT NULL DEFAULT '{}',
  ADD COLUMN conversation_id uuid,
  ADD COLUMN restored_at timestamptz,
  ADD COLUMN restored_by uuid,
  ADD COLUMN burst boolean NOT NULL DEFAULT false,
  -- SLA alerts already sent (hours after filing), so each fires once.
  ADD COLUMN alerts_sent int[] NOT NULL DEFAULT '{}';
CREATE INDEX reports_priority_open ON safety.reports (sla_due_at)
  WHERE status = 'open' AND priority <> 'standard';

-- Reporters whose automatic disables were wrongly made (restored by a moderator).
CREATE TABLE safety.reporter_standing (
  user_id uuid PRIMARY KEY,
  wrongful_reports int NOT NULL DEFAULT 0 CHECK (wrongful_reports >= 0),
  warned_at timestamptz,
  limited_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Warnings shown to the user in the app.
CREATE TABLE safety.warnings (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  report_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  acknowledged_at timestamptz
);
CREATE INDEX warnings_user ON safety.warnings (user_id, created_at DESC);

-- Messages flagged by the chat-scanning rules: the message and the 5 before it, nothing more.
CREATE TABLE safety.chat_flags (
  id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL,
  seq bigint NOT NULL,
  sender_id uuid NOT NULL,
  recipient_id uuid NOT NULL,
  rule_id text NOT NULL CHECK (rule_id ~ '^[a-z][a-z_]{1,39}$'),
  rule_version int NOT NULL CHECK (rule_version >= 1),
  severity text NOT NULL CHECK (severity IN ('review', 'priority')),
  context jsonb NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'confirmed', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid,
  UNIQUE (conversation_id, seq, rule_id)
);
CREATE INDEX chat_flags_status ON safety.chat_flags (status, created_at);
CREATE INDEX chat_flags_rule ON safety.chat_flags (rule_id, rule_version, status);

-- One appeal per ban.
CREATE TABLE safety.appeals (
  id uuid PRIMARY KEY,
  ban_id uuid NOT NULL UNIQUE,
  user_id uuid NOT NULL,
  statement text NOT NULL CHECK (char_length(statement) BETWEEN 10 AND 2000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'upheld', 'overturned')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid,
  decision_note text
);
CREATE INDEX appeals_status ON safety.appeals (status, created_at);

-- A moderator's request for a live face check (Path 1 users and others).
CREATE TABLE safety.verification_requests (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  requested_by uuid,
  report_id uuid,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'passed', 'failed', 'expired')),
  due_at timestamptz NOT NULL,
  face_check_id uuid,
  -- The best frame of the passed check, sealed, kept only until a moderator closes the request.
  frame_key text CHECK (frame_key IS NULL OR frame_key LIKE 'verification/%'),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE UNIQUE INDEX verification_requests_one_open ON safety.verification_requests (user_id)
  WHERE status = 'open';
CREATE INDEX verification_requests_status ON safety.verification_requests (status, due_at);

-- A moderator can now restore what was disabled automatically and ask for a face check.
ALTER TABLE safety.reports DROP CONSTRAINT reports_resolution_check;
ALTER TABLE safety.reports ADD CONSTRAINT reports_resolution_check CHECK (
  resolution IN ('dismiss', 'warn', 'hide', 'unhide', 'ban', 'restore', 'request_verification')
);

-- Down Migration
-- The new resolutions map to their nearest Phase 10 one before the old check comes back.
UPDATE safety.reports SET resolution = 'dismiss' WHERE resolution = 'restore';
UPDATE safety.reports SET resolution = 'warn' WHERE resolution = 'request_verification';
ALTER TABLE safety.reports DROP CONSTRAINT reports_resolution_check;
ALTER TABLE safety.reports ADD CONSTRAINT reports_resolution_check CHECK (
  resolution IN ('dismiss', 'warn', 'hide', 'unhide', 'ban')
);
DROP TABLE safety.verification_requests;
DROP TABLE safety.appeals;
DROP TABLE safety.chat_flags;
DROP TABLE safety.warnings;
DROP TABLE safety.reporter_standing;
DROP INDEX safety.reports_priority_open;
ALTER TABLE safety.reports DROP COLUMN alerts_sent, DROP COLUMN burst, DROP COLUMN restored_by,
  DROP COLUMN restored_at, DROP COLUMN conversation_id, DROP COLUMN message_seqs,
  DROP COLUMN photo_ids, DROP COLUMN content_disabled_at, DROP COLUMN reviewed_at,
  DROP COLUMN sla_due_at, DROP COLUMN via, DROP COLUMN priority, DROP COLUMN category;
