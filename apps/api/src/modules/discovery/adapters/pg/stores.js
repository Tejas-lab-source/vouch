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
