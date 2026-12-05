-- Up Migration
-- Phase 17, Stage 4 (ADR 0062). Ranking experiments, the daily per-variant metrics and the
-- monthly fairness report. Expand-only: new tables, nothing existing changes.

-- One row per experiment. Only ONE experiment runs at a time (the unique index below), so a
-- student is never in two at once. `variants` is a list of {key, weight, config}: weights add
-- up to 100 and `config` holds only ranker settings (validated in the application and in the
-- admin contract). `salt` makes the assignment of this experiment independent of the others.
CREATE TABLE discovery.experiments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 3 AND 80),
  salt text NOT NULL DEFAULT gen_random_uuid()::text,
  variants jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('running', 'stopped')),
  hypothesis text NOT NULL DEFAULT '' CHECK (char_length(hypothesis) <= 500),
  started_at timestamptz NOT NULL DEFAULT now(),
  stopped_at timestamptz,
  started_by uuid,
  stopped_by uuid,
  stop_note text CHECK (char_length(stop_note) <= 500)
);
CREATE UNIQUE INDEX experiments_one_running ON discovery.experiments ((true)) WHERE status = 'running';

-- Recorded once per student and experiment (first deck build while it runs); never changed.
CREATE TABLE discovery.experiment_assignments (
  experiment_id uuid NOT NULL REFERENCES discovery.experiments (id),
  user_id uuid NOT NULL,
  variant text NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (experiment_id, user_id)
);
CREATE INDEX experiment_assignments_user ON discovery.experiment_assignments (user_id);

-- Reporters only, by day: a report is a safety fact, never a taste signal, so the target is not
-- kept. Used for "reports per 1,000 impressions". Rows older than 90 days are deleted nightly.
CREATE TABLE discovery.report_marks (
  day date NOT NULL,
  reporter_id uuid NOT NULL,
  n integer NOT NULL DEFAULT 1,
  PRIMARY KEY (day, reporter_id)
);

-- One row per day and variant ('all' when no experiment runs, and always one 'all' row).
-- Aggregates only: no student appears in it.
CREATE TABLE discovery.recs_metrics_daily (
  day date NOT NULL,
  variant text NOT NULL,
  experiment_id uuid,
  active_students integer NOT NULL,
  impressions integer NOT NULL,
  likes integer NOT NULL,
  matches integer NOT NULL,
  good_conversations integer NOT NULL,
  students_with_match_7d integer NOT NULL,
  top_decile_like_share real,
  return_d7_cohort integer NOT NULL DEFAULT 0,
  return_d7 integer NOT NULL DEFAULT 0,
  return_d30_cohort integer NOT NULL DEFAULT 0,
  return_d30 integer NOT NULL DEFAULT 0,
  reports integer NOT NULL DEFAULT 0,
  blocks integer NOT NULL DEFAULT 0,
  computed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, variant)
);

-- One row per month: exposure and like distribution, in aggregate only.
CREATE TABLE discovery.fairness_reports (
  month date PRIMARY KEY,
  data jsonb NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now()
);

-- The nightly consistency check (a deleted account must leave no rows) reads user-id columns of
-- every table that holds student data. Stages 2 and 3 (taste, vectors) were missing this grant:
-- the check would have failed on them, so it is added here with the new tables.
GRANT SELECT (user_id) ON discovery.taste_counts, discovery.taste_summary,
  discovery.taste_settings, discovery.user_vectors, discovery.experiment_assignments
  TO vouch_platform;
GRANT SELECT (reporter_id) ON discovery.report_marks TO vouch_platform;

-- Down Migration
REVOKE SELECT (reporter_id) ON discovery.report_marks FROM vouch_platform;
REVOKE SELECT (user_id) ON discovery.taste_counts, discovery.taste_summary,
  discovery.taste_settings, discovery.user_vectors, discovery.experiment_assignments
  FROM vouch_platform;
DROP TABLE discovery.fairness_reports;
DROP TABLE discovery.recs_metrics_daily;
DROP TABLE discovery.report_marks;
DROP TABLE discovery.experiment_assignments;
DROP TABLE discovery.experiments;
