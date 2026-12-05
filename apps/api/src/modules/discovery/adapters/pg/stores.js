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
