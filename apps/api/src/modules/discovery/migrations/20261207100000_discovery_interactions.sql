-- Up Migration
-- Phase 16, Stage 3 (ADR 0054): discovery's first schema. One small row per thing a student did
-- with a card, kept to feed the recommendation work of Phase 17 (nothing reads it for ranking
-- yet). Message text, locations, exact timings and device ids never get here.
CREATE SCHEMA discovery;
GRANT USAGE ON SCHEMA discovery TO vouch_discovery;
ALTER DEFAULT PRIVILEGES IN SCHEMA discovery
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vouch_discovery;

-- kind: 1 impression, 2 profile_open, 3 photos_viewed_3plus, 4 like, 5 pass, 6 match,
-- 7 unmatch (by a person), 8 block, 9 both_replied, 10 ten_messages.
-- user_id is who acted (or, for match and chat milestones, each of the two people in turn).
-- dwell is a bucket (1 under 2 s, 2 to 10 s, 3 over 10 s), never seconds. position and
-- deck_build_id exist only on impressions. Reports are never written here (a test checks it).
-- Monthly range partitions: retention is dropping a partition, not a bulk delete. No primary
-- key: an event is applied once by the inbox, and a key would have to include created_at.
CREATE TABLE discovery.interactions (
  user_id uuid NOT NULL,
  target_id uuid NOT NULL,
  kind smallint NOT NULL CHECK (kind BETWEEN 1 AND 10),
  dwell smallint CHECK (dwell BETWEEN 1 AND 3),
  position smallint CHECK (position BETWEEN 0 AND 9999),
  deck_build_id uuid,
  created_at timestamptz NOT NULL,
  CHECK (user_id <> target_id)
) PARTITION BY RANGE (created_at);
CREATE INDEX interactions_user ON discovery.interactions (user_id, created_at);
CREATE INDEX interactions_target ON discovery.interactions (target_id);

-- Rows of people under a legal hold, copied here before their month's partition is dropped.
CREATE TABLE discovery.interactions_held (LIKE discovery.interactions INCLUDING DEFAULTS);
CREATE INDEX interactions_held_user ON discovery.interactions_held (user_id);
CREATE INDEX interactions_held_target ON discovery.interactions_held (target_id);

-- The module's role cannot own the partitioned table, so partitions are made and dropped by
-- these two functions (run with the migrating role's rights). They accept only monthly
-- partitions of this table, and never drop one that could still hold unexpired rows.
CREATE FUNCTION discovery.ensure_partitions(months_ahead int) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  first_month date := (date_trunc('month', now() AT TIME ZONE 'UTC') - interval '1 month')::date;
  created int := 0;
  month_start date;
  part_name text;
BEGIN
  IF months_ahead < 0 OR months_ahead > 12 THEN
    RAISE EXCEPTION 'months_ahead out of range';
  END IF;
  FOR i IN 0..(months_ahead + 1) LOOP
    month_start := (first_month + make_interval(months => i))::date;
    part_name := format('interactions_y%sm%s', to_char(month_start, 'YYYY'), to_char(month_start, 'MM'));
    IF to_regclass(format('discovery.%I', part_name)) IS NULL THEN
      EXECUTE format(
        'CREATE TABLE discovery.%I PARTITION OF discovery.interactions FOR VALUES FROM (%L) TO (%L)',
        part_name,
        (month_start::timestamp AT TIME ZONE 'UTC'),
        ((month_start + interval '1 month')::date::timestamp AT TIME ZONE 'UTC'));
      created := created + 1;
    END IF;
  END LOOP;
  RETURN created;
END
$$;

CREATE FUNCTION discovery.drop_partition(part_name text, not_after timestamptz) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  month_start date;
  month_end timestamptz;
BEGIN
  IF part_name !~ '^interactions_y[0-9]{4}m[0-9]{2}$' THEN
    RAISE EXCEPTION 'not an interactions partition: %', part_name;
  END IF;
  month_start := to_date(substr(part_name, 15, 4) || substr(part_name, 20, 2), 'YYYYMM');
  month_end := ((month_start + interval '1 month')::date::timestamp AT TIME ZONE 'UTC');
  -- Never earlier than 30 days after the end of the month, whatever the caller asks.
  IF month_end > not_after OR month_end > now() - interval '30 days' THEN
    RETURN false;
  END IF;
  IF to_regclass(format('discovery.%I', part_name)) IS NULL THEN
    RETURN false;
  END IF;
  EXECUTE format('DROP TABLE discovery.%I', part_name);
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION discovery.ensure_partitions(int), discovery.drop_partition(text, timestamptz)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION discovery.ensure_partitions(int), discovery.drop_partition(text, timestamptz)
  TO vouch_discovery;

SELECT discovery.ensure_partitions(2);

-- The consistency job (a deleted account must leave no rows) reads user-id columns only.
GRANT USAGE ON SCHEMA discovery TO vouch_platform;
GRANT SELECT (user_id, target_id) ON discovery.interactions, discovery.interactions_held
  TO vouch_platform;

-- Down Migration
REVOKE SELECT (user_id, target_id) ON discovery.interactions, discovery.interactions_held
  FROM vouch_platform;
REVOKE USAGE ON SCHEMA discovery FROM vouch_platform;
DROP SCHEMA discovery CASCADE;
