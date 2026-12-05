// @ts-check

/**
 * @typedef {object} InteractionRow
 * @property {string} userId
 * @property {string} targetId
 * @property {number} kind
 * @property {number | null} [dwell]
 * @property {number | null} [position]
 * @property {string | null} [deckBuildId]
 * @property {number | null} [slot]  Phase 17: 0 ranked, 1 exploration (impressions only).
 * @property {Date} at
 */

/**
 * Discovery's Postgres stores (role `vouch_discovery`), bound to one transaction.
 * @param {import('postgres').TransactionSql} tx
 */
export function createDiscoveryStores(tx) {
  return {
    interactions: {
      /** One statement for the whole batch. @param {InteractionRow[]} rows */
      insertMany: async (rows) => {
        const usable = rows.filter((r) => r.userId !== r.targetId);
        if (usable.length === 0) return 0;
        return (
          await tx`INSERT INTO discovery.interactions
              (user_id, target_id, kind, dwell, position, deck_build_id, slot, created_at)
            SELECT * FROM unnest(
              ${usable.map((r) => r.userId)}::uuid[],
              ${usable.map((r) => r.targetId)}::uuid[],
              ${usable.map((r) => r.kind)}::smallint[],
              ${usable.map((r) => r.dwell ?? null)}::smallint[],
              ${usable.map((r) => r.position ?? null)}::smallint[],
              ${usable.map((r) => r.deckBuildId ?? null)}::uuid[],
              ${usable.map((r) => r.slot ?? null)}::smallint[],
              ${usable.map((r) => r.at.toISOString())}::timestamptz[])`
        ).count;
      },
      /** Erasure: the user's rows, as actor or as the one acted on, in both tables. @param {string} userId */
      removeForUser: async (userId) => {
        const a = await tx`DELETE FROM discovery.interactions
          WHERE user_id = ${userId} OR target_id = ${userId}`;
        const b = await tx`DELETE FROM discovery.interactions_held
          WHERE user_id = ${userId} OR target_id = ${userId}`;
        return a.count + b.count;
      },
      /** The user's own rows, for the data export. @param {string} userId @param {number} limit */
      forUser: async (userId, limit) =>
        /** @type {any[]} */ (
          await tx`SELECT target_id, kind, dwell, created_at FROM (
              SELECT target_id, kind, dwell, created_at FROM discovery.interactions
                WHERE user_id = ${userId}
              UNION ALL
              SELECT target_id, kind, dwell, created_at FROM discovery.interactions_held
                WHERE user_id = ${userId}
            ) x ORDER BY created_at DESC LIMIT ${limit}`
        ),
      /** Counts by kind of the user's rows (lawful `activity` scope). @param {string} userId */
      countsForUser: async (userId) =>
        /** @type {any[]} */ (
          await tx`SELECT kind, count(*)::int AS n FROM (
              SELECT kind FROM discovery.interactions WHERE user_id = ${userId}
              UNION ALL
              SELECT kind FROM discovery.interactions_held WHERE user_id = ${userId}
            ) x GROUP BY kind ORDER BY kind`
        ),
    },
    // Phase 17, Stage 2 (ADR 0060): durable taste counters, summaries and the student's setting.
    taste: {
      /** @param {string} userId */
      counts: async (userId) =>
        /** @type {{ feature: string, shown: number, liked: number }[]} */ (
          await tx`SELECT feature, shown, liked FROM discovery.taste_counts WHERE user_id = ${userId}`
        ),
      /**
       * Copies counters from Redis; only rows that changed are written (a primary-key-only table,
       * so an update is a HOT update).
       * @param {string} userId @param {{ feature: string, shown: number, liked: number }[]} rows
       */
      upsertCounts: async (userId, rows) => {
        if (rows.length === 0) return 0;
        return (
          await tx`INSERT INTO discovery.taste_counts (user_id, feature, shown, liked)
            SELECT ${userId}::uuid, * FROM unnest(
              ${rows.map((r) => r.feature)}::text[],
              ${rows.map((r) => r.shown)}::int[],
              ${rows.map((r) => r.liked)}::int[])
            ON CONFLICT (user_id, feature) DO UPDATE
              SET shown = EXCLUDED.shown, liked = EXCLUDED.liked
              WHERE (discovery.taste_counts.shown, discovery.taste_counts.liked)
                IS DISTINCT FROM (EXCLUDED.shown, EXCLUDED.liked)`
        ).count;
      },
      /** @param {string} userId @param {{ n: number, o: number, w: Record<string, number> }} summary */
      putSummary: async (userId, summary) =>
        tx`INSERT INTO discovery.taste_summary (user_id, swipes, overall, weights, updated_at)
          VALUES (${userId}, ${summary.n}, ${summary.o}, ${tx.json(summary.w)}, now())
          ON CONFLICT (user_id) DO UPDATE SET swipes = EXCLUDED.swipes,
            overall = EXCLUDED.overall, weights = EXCLUDED.weights, updated_at = now()`,
      /** @param {readonly string[]} userIds */
      summaries: async (userIds) =>
        /** @type {{ userId: string, swipes: number, overall: number, weights: Record<string, number>, updatedAt: Date }[]} */ (
          userIds.length === 0
            ? []
            : await tx`SELECT user_id, swipes, overall, weights, updated_at
                FROM discovery.taste_summary WHERE user_id = ANY(${[...userIds]}::uuid[])`
        ),
      /** Everything about one student's taste: counters and summary (reset, deletion). @param {string} userId */
      remove: async (userId) => {
        const a = await tx`DELETE FROM discovery.taste_counts WHERE user_id = ${userId}`;
        const b = await tx`DELETE FROM discovery.taste_summary WHERE user_id = ${userId}`;
        return a.count + b.count;
      },
      /** @param {string} userId */
      personalised: async (userId) =>
        (await tx`SELECT personalise FROM discovery.taste_settings WHERE user_id = ${userId}`)[0]
          ?.personalise ?? true,
      /** @param {string} userId @param {boolean} personalise */
      setPersonalised: async (userId, personalise) =>
        tx`INSERT INTO discovery.taste_settings (user_id, personalise, updated_at)
          VALUES (${userId}, ${personalise}, now())
          ON CONFLICT (user_id) DO UPDATE SET personalise = EXCLUDED.personalise, updated_at = now()`,
      /** Students who turned learning off, to rebuild the Redis set after a loss. */
      offUsers: async () =>
        /** @type {string[]} */ (
          (await tx`SELECT user_id FROM discovery.taste_settings WHERE NOT personalise`).map(
            (r) => r.userId,
          )
        ),
      /** Erasure. @param {string} userId */
      removeSettings: async (userId) =>
        tx`DELETE FROM discovery.taste_settings WHERE user_id = ${userId}`,
    },
    // Phase 17, Stage 3 (ADR 0061): the nightly model and its vectors (written by the trainer).
    cf: {
      /** The newest model the trainer approved. */
      latestUsable: async () =>
        /** @type {{ version: number, trainedAt: Date, users: number, swipes: number, usable: boolean, metrics: Record<string, any> } | undefined} */ (
          (
            await tx`SELECT version, trained_at, users, swipes, usable, metrics
              FROM discovery.cf_models WHERE usable ORDER BY version DESC LIMIT 1`
          )[0]
        ),
      /** @param {number} version @param {readonly string[]} userIds */
      vectors: async (version, userIds) =>
        userIds.length === 0
          ? /** @type {{ userId: string, vector: number[], appeal: number[] }[]} */ ([])
          : /** @type {{ userId: string, vector: number[], appeal: number[] }[]} */ (
              await tx`SELECT user_id, vector, appeal FROM discovery.user_vectors
                WHERE model_version = ${version} AND user_id = ANY(${[...userIds]}::uuid[])`
            ),
      /** Erasure. @param {string} userId */
      removeVectors: async (userId) =>
        (await tx`DELETE FROM discovery.user_vectors WHERE user_id = ${userId}`).count,
      /** Whether any current vectors are stored for the student (the export says so). @param {string} userId */
      hasVectors: async (userId) =>
        (await tx`SELECT 1 FROM discovery.user_vectors WHERE user_id = ${userId} LIMIT 1`).length >
        0,
    },
    experiments: {
      /** The running experiment, or null. */
      running: async () => {
        const [row] =
          await tx`SELECT id, name, salt, variants, started_at FROM discovery.experiments
          WHERE status = 'running'`;
        return row ?? null;
      },
      /** @param {number} limit */
      list: async (limit) =>
        /** @type {any[]} */ (
          await tx`SELECT e.id, e.name, e.variants, e.status, e.hypothesis, e.started_at, e.stopped_at,
              e.stop_note,
              (SELECT count(*) FROM discovery.experiment_assignments a WHERE a.experiment_id = e.id)::int AS assigned
            FROM discovery.experiments e ORDER BY e.started_at DESC LIMIT ${limit}`
        ),
      /** @param {string} id */
      find: async (id) => {
        const [row] =
          await tx`SELECT id, name, status FROM discovery.experiments WHERE id = ${id} FOR UPDATE`;
        return row ?? null;
      },
      /** @param {{ name: string, hypothesis: string, variants: unknown, by: string, at: Date }} input */
      start: async ({ name, hypothesis, variants, by, at }) => {
        const [row] = await tx`INSERT INTO discovery.experiments
            (name, hypothesis, variants, status, started_at, started_by)
          VALUES (${name}, ${hypothesis}, ${tx.json(/** @type {any} */ (variants))}, 'running',
            ${at.toISOString()}::timestamptz, ${by})
          RETURNING id`;
        return /** @type {{ id: string }} */ (row).id;
      },
      /** @param {string} id @param {{ note: string, by: string, at: Date }} input */
      stop: async (id, { note, by, at }) => {
        await tx`UPDATE discovery.experiments SET status = 'stopped', stopped_at = ${at.toISOString()}::timestamptz,
            stopped_by = ${by}, stop_note = ${note} WHERE id = ${id}`;
      },
      /**
       * The student's recorded variant, or records `variant` (the first writer wins).
       * @param {string} experimentId @param {string} userId @param {string} variant
       */
      assign: async (experimentId, userId, variant) => {
        const [row] =
          await tx`INSERT INTO discovery.experiment_assignments (experiment_id, user_id, variant)
          VALUES (${experimentId}, ${userId}, ${variant})
          ON CONFLICT (experiment_id, user_id) DO UPDATE SET variant = discovery.experiment_assignments.variant
          RETURNING variant`;
        return /** @type {{ variant: string }} */ (row).variant;
      },
      /** @param {string} userId */
      forUser: async (userId) =>
        /** @type {any[]} */ (
          await tx`SELECT e.name, a.variant, a.assigned_at FROM discovery.experiment_assignments a
            JOIN discovery.experiments e ON e.id = a.experiment_id
            WHERE a.user_id = ${userId} ORDER BY a.assigned_at DESC`
        ),
      /** Erasure. @param {string} userId */
      removeForUser: async (userId) => {
        await tx`DELETE FROM discovery.experiment_assignments WHERE user_id = ${userId}`;
        await tx`DELETE FROM discovery.report_marks WHERE reporter_id = ${userId}`;
      },
    },

    metrics: {
      /** @param {string} reporterId @param {string} day  YYYY-MM-DD */
      markReport: async (reporterId, day) => {
        await tx`INSERT INTO discovery.report_marks (day, reporter_id) VALUES (${day}::date, ${reporterId})
          ON CONFLICT (day, reporter_id) DO UPDATE SET n = discovery.report_marks.n + 1`;
      },
      /** @param {string} day @param {number} keepDays */
      pruneReportMarks: async (day, keepDays) =>
        (await tx`DELETE FROM discovery.report_marks WHERE day < ${day}::date - ${keepDays}::int`)
          .count,
      /** Profiles in the pool. */
      profiles: async () =>
        Number((await tx`SELECT count(*) AS n FROM profiles.candidates_v`)[0]?.n ?? 0),
      /**
       * One row per student active, a new-student cohort member or a reporter in the 7 days
       * ending on `day` (inclusive), with the variant of the experiment running then.
       * @param {string} day  YYYY-MM-DD
       */
      studentFacts: async (day) =>
        /** @type {any[]} */ (
          await tx`
          WITH bounds AS (
            SELECT (${day}::date - 6)::timestamptz AS a, (${day}::date + 1)::timestamptz AS b,
              ${day}::date AS day
          ),
          exp AS (
            SELECT e.id FROM discovery.experiments e, bounds
            WHERE e.started_at < bounds.b AND (e.stopped_at IS NULL OR e.stopped_at >= bounds.a)
            ORDER BY e.started_at DESC LIMIT 1
          ),
          v AS (
            SELECT a.user_id, a.variant FROM discovery.experiment_assignments a JOIN exp ON exp.id = a.experiment_id
          ),
          w AS (
            SELECT i.user_id,
              count(*) FILTER (WHERE i.kind = 1)::int AS impressions,
              count(*) FILTER (WHERE i.kind = 4)::int AS likes,
              count(*) FILTER (WHERE i.kind IN (4, 5))::int AS swipes,
              count(*) FILTER (WHERE i.kind = 6)::int AS matches,
              count(*) FILTER (WHERE i.kind = 8)::int AS blocks
            FROM discovery.interactions i, bounds
            WHERE i.created_at >= bounds.a AND i.created_at < bounds.b
            GROUP BY i.user_id
          ),
          good AS (
            SELECT t.user_id, count(*)::int AS n
            FROM discovery.interactions t, bounds
            WHERE t.kind = 10 AND t.created_at >= bounds.a AND t.created_at < bounds.b
              AND EXISTS (SELECT 1 FROM discovery.interactions r
                WHERE r.user_id = t.user_id AND r.target_id = t.target_id AND r.kind = 9)
            GROUP BY t.user_id
          ),
          act AS (
            SELECT DISTINCT i.user_id, (i.created_at AT TIME ZONE 'UTC')::date AS d
            FROM discovery.interactions i, bounds
            WHERE i.kind IN (4, 5) AND i.created_at >= (bounds.day - 120)::timestamptz AND i.created_at < bounds.b
          ),
          first AS (SELECT user_id, min(d) AS d0 FROM act GROUP BY user_id),
          cohort AS (
            SELECT f.user_id, f.d0 = bounds.day - 7 AS in7, f.d0 = bounds.day - 30 AS in30,
              EXISTS (SELECT 1 FROM act a WHERE a.user_id = f.user_id AND a.d > f.d0 AND a.d <= f.d0 + 7) AS r7,
              EXISTS (SELECT 1 FROM act a WHERE a.user_id = f.user_id AND a.d > f.d0 AND a.d <= f.d0 + 30) AS r30
            FROM first f, bounds WHERE f.d0 IN (bounds.day - 7, bounds.day - 30)
          ),
          rep AS (
            SELECT m.reporter_id AS user_id, sum(m.n)::int AS n FROM discovery.report_marks m, bounds
            WHERE m.day > bounds.day - 7 AND m.day <= bounds.day GROUP BY m.reporter_id
          ),
          ids AS (
            SELECT user_id FROM w UNION SELECT user_id FROM cohort UNION SELECT user_id FROM rep
          )
          SELECT coalesce(v.variant, 'unassigned') AS variant,
            coalesce(w.impressions, 0) AS impressions, coalesce(w.likes, 0) AS likes,
            coalesce(w.swipes, 0) AS swipes, coalesce(w.matches, 0) AS matches,
            coalesce(w.blocks, 0) AS blocks, coalesce(good.n, 0) AS good, coalesce(rep.n, 0) AS reports,
            coalesce(cohort.in7, false) AS in_d7, coalesce(cohort.in7 AND cohort.r7, false) AS returned_d7,
            coalesce(cohort.in30, false) AS in_d30, coalesce(cohort.in30 AND cohort.r30, false) AS returned_d30,
            (SELECT id FROM exp) AS experiment_id
          FROM ids
            LEFT JOIN v ON v.user_id = ids.user_id LEFT JOIN w ON w.user_id = ids.user_id
            LEFT JOIN good ON good.user_id = ids.user_id LEFT JOIN rep ON rep.user_id = ids.user_id
            LEFT JOIN cohort ON cohort.user_id = ids.user_id`
        ),
      /**
       * Likes received per (variant of the liker, target) in the 7 days ending on `day`.
       * @param {string} day
       */
      targetLikes: async (day) =>
        /** @type {any[]} */ (
          await tx`
          WITH exp AS (
            SELECT e.id FROM discovery.experiments e
            WHERE e.started_at < (${day}::date + 1)::timestamptz
              AND (e.stopped_at IS NULL OR e.stopped_at >= (${day}::date - 6)::timestamptz)
            ORDER BY e.started_at DESC LIMIT 1
          )
          SELECT coalesce(a.variant, 'unassigned') AS variant, i.target_id::text AS target, count(*)::int AS likes
          FROM discovery.interactions i
            LEFT JOIN discovery.experiment_assignments a
              ON a.user_id = i.user_id AND a.experiment_id = (SELECT id FROM exp)
          WHERE i.kind = 4 AND i.created_at >= (${day}::date - 6)::timestamptz
            AND i.created_at < (${day}::date + 1)::timestamptz
          GROUP BY 1, 2`
        ),
      /** @param {string} day @param {string | null} experimentId @param {any[]} rows */
      putDaily: async (day, experimentId, rows) => {
        for (const r of rows) {
          await tx`INSERT INTO discovery.recs_metrics_daily
              (day, variant, experiment_id, active_students, impressions, likes, matches, good_conversations,
               students_with_match_7d, top_decile_like_share, return_d7_cohort, return_d7,
               return_d30_cohort, return_d30, reports, blocks, computed_at)
            VALUES (${day}::date, ${r.variant}, ${r.variant === 'all' ? null : experimentId}, ${r.activeStudents},
              ${r.impressions}, ${r.likes}, ${r.matches}, ${r.goodConversations}, ${r.studentsWithMatch7d},
              ${r.topDecileLikeShare}, ${r.returnD7Cohort}, ${r.returnD7}, ${r.returnD30Cohort},
              ${r.returnD30}, ${r.reports}, ${r.blocks}, now())
            ON CONFLICT (day, variant) DO UPDATE SET experiment_id = EXCLUDED.experiment_id,
              active_students = EXCLUDED.active_students, impressions = EXCLUDED.impressions,
              likes = EXCLUDED.likes, matches = EXCLUDED.matches, good_conversations = EXCLUDED.good_conversations,
              students_with_match_7d = EXCLUDED.students_with_match_7d,
              top_decile_like_share = EXCLUDED.top_decile_like_share, return_d7_cohort = EXCLUDED.return_d7_cohort,
              return_d7 = EXCLUDED.return_d7, return_d30_cohort = EXCLUDED.return_d30_cohort,
              return_d30 = EXCLUDED.return_d30, reports = EXCLUDED.reports, blocks = EXCLUDED.blocks,
              computed_at = now()`;
        }
      },
      /** @param {number} days */
      listDaily: async (days) =>
        /** @type {any[]} */ (
          await tx`SELECT day::text AS day, variant, experiment_id, active_students, impressions, likes, matches,
              good_conversations, students_with_match_7d, top_decile_like_share, return_d7_cohort, return_d7,
              return_d30_cohort, return_d30, reports, blocks
            FROM discovery.recs_metrics_daily WHERE day > current_date - ${days}::int
            ORDER BY day DESC, variant`
        ),
      /**
       * Per-profile impressions and likes received in [from, to), for the fairness report. No
       * profile id leaves the query: only gender, newness and the two counts.
       * @param {string} from @param {string} to
       */
      profileFacts: async (from, to) =>
        /** @type {any[]} */ (
          await tx`
          SELECT p.gender::int AS gender, (p.created_at >= ${to}::date - 14) AS is_new,
            coalesce(i.impressions, 0)::int AS impressions, coalesce(i.likes, 0)::int AS likes
          FROM profiles.candidates_v p
            LEFT JOIN (
              SELECT target_id, count(*) FILTER (WHERE kind = 1) AS impressions,
                count(*) FILTER (WHERE kind = 4) AS likes
              FROM discovery.interactions
              WHERE kind IN (1, 4) AND created_at >= ${from}::date AND created_at < ${to}::date
              GROUP BY target_id) i ON i.target_id = p.user_id`
        ),
      /** @param {string} month  First day of the month. @param {unknown} data */
      putFairness: async (month, data) => {
        await tx`INSERT INTO discovery.fairness_reports (month, data) VALUES (${month}::date, ${tx.json(/** @type {any} */ (data))})
          ON CONFLICT (month) DO UPDATE SET data = EXCLUDED.data, computed_at = now()`;
      },
      /** @param {number} limit */
      listFairness: async (limit) =>
        /** @type {any[]} */ (
          await tx`SELECT month::text AS month, data, computed_at FROM discovery.fairness_reports
            ORDER BY month DESC LIMIT ${limit}`
        ),
    },

    maintenance: {
      /** @param {number} monthsAhead */
      ensurePartitions: async (monthsAhead) =>
        Number((await tx`SELECT discovery.ensure_partitions(${monthsAhead}) AS n`)[0]?.n ?? 0),
      /** Names of the monthly partitions, oldest first. */
      partitions: async () =>
        /** @type {string[]} */ (
          (
            await tx`SELECT c.relname AS name FROM pg_inherits i
              JOIN pg_class c ON c.oid = i.inhrelid
              JOIN pg_class p ON p.oid = i.inhparent
              JOIN pg_namespace n ON n.oid = p.relnamespace
              WHERE n.nspname = 'discovery' AND p.relname = 'interactions' ORDER BY c.relname`
          ).map((r) => r.name)
        ),
      /** Sizes for the dashboard. */
      partitionSizes: async () =>
        /** @type {{ name: string, bytes: number, rows: number }[]} */ (
          /** @type {any} */ (
            await tx`SELECT c.relname AS name, pg_total_relation_size(c.oid)::float8 AS bytes,
                greatest(c.reltuples, 0)::float8 AS rows
              FROM pg_inherits i
              JOIN pg_class c ON c.oid = i.inhrelid
              JOIN pg_class p ON p.oid = i.inhparent
              JOIN pg_namespace n ON n.oid = p.relnamespace
              WHERE n.nspname = 'discovery' AND p.relname = 'interactions' ORDER BY c.relname`
          )
        ),
      /** People under a legal hold, from the published view. */
      heldUserIds: async () =>
        /** @type {string[]} */ (
          (await tx`SELECT user_id FROM identity.held_users_v`).map((r) => r.userId)
        ),
      /**
       * Copies the rows of held people out of a partition about to be dropped.
       * @param {string} partition  Validated by the caller (`partitionStart`).
       * @param {readonly string[]} heldIds
       */
      copyHeld: async (partition, heldIds) => {
        if (heldIds.length === 0) return 0;
        return (
          await tx`INSERT INTO discovery.interactions_held
              (user_id, target_id, kind, dwell, position, deck_build_id, slot, created_at)
            SELECT user_id, target_id, kind, dwell, position, deck_build_id, slot, created_at
            FROM discovery.${tx(partition)}
            WHERE user_id = ANY(${[...heldIds]}::uuid[]) OR target_id = ANY(${[...heldIds]}::uuid[])`
        ).count;
      },
      /** @param {string} partition @param {Date} notAfter */
      dropPartition: async (partition, notAfter) =>
        Boolean(
          (
            await tx`SELECT discovery.drop_partition(${partition}, ${notAfter.toISOString()}::timestamptz) AS dropped`
          )[0]?.dropped,
        ),
      /**
       * Deletes one batch of impressions older than the cutoff from one partition (a row id is
       * only unique inside its partition), except those of held people.
       * @param {string} partition  Validated by the caller (`partitionStart`).
       * @param {Date} olderThan @param {readonly string[]} heldIds @param {number} limit
       */
      deleteOldImpressions: async (partition, olderThan, heldIds, limit) =>
        (
          await tx`DELETE FROM discovery.${tx(partition)} WHERE ctid = ANY(ARRAY(
              SELECT ctid FROM discovery.${tx(partition)}
              WHERE kind = 1 AND created_at < ${olderThan.toISOString()}::timestamptz
                AND NOT (user_id = ANY(${[...heldIds]}::uuid[]))
                AND NOT (target_id = ANY(${[...heldIds]}::uuid[]))
              LIMIT ${limit}))`
        ).count,
      /**
       * Held rows past the retention of a person whose hold has ended.
       * @param {Date} olderThan @param {readonly string[]} heldIds @param {number} limit
       */
      releaseHeld: async (olderThan, heldIds, limit) =>
        (
          await tx`DELETE FROM discovery.interactions_held WHERE ctid = ANY(ARRAY(
              SELECT ctid FROM discovery.interactions_held
              WHERE created_at < ${olderThan.toISOString()}::timestamptz
                AND NOT (user_id = ANY(${[...heldIds]}::uuid[]))
                AND NOT (target_id = ANY(${[...heldIds]}::uuid[]))
              LIMIT ${limit}))`
        ).count,
    },
  };
}
