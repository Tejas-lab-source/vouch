// @ts-check

/**
 * Postgres stores of radar (role `vouch_radar`), bound to one transaction. Only settings and
 * private-zone hashes live here; no position data of any kind (ADR 0065).
 * @param {import('postgres').TransactionSql} tx
 */
export function createRadarStores(tx) {
  return {
    settings: {
      /** @param {string} userId */
      find: async (userId) =>
        /** @type {{ visibility: string | null, enabledAt: Date | null } | null} */ (
          /** @type {any} */ (
            (
              await tx`SELECT visibility, enabled_at FROM radar.settings WHERE user_id = ${userId}`
            )[0]
          ) ?? null
        ),
      /**
       * Phase 29 (ADR 0132): Radar ON. Needs the row (a visibility was chosen first).
       * @param {string} userId @param {Date} at
       */
      enable: async (userId, at) => {
        await tx`UPDATE radar.settings SET enabled_at = ${at}, updated_at = ${at} WHERE user_id = ${userId}`;
      },
      /**
       * Radar OFF. Returns whether it was on. Safe to repeat.
       * @param {string} userId @param {Date} at
       */
      disable: async (userId, at) =>
        (
          await tx`UPDATE radar.settings SET enabled_at = NULL, updated_at = ${at}
            WHERE user_id = ${userId} AND enabled_at IS NOT NULL`
        ).count > 0,
      /**
       * The visibility choice of many people (people without a row are absent).
       * @param {readonly string[]} userIds
       * @returns {Promise<Map<string, string | null>>}
       */
      visibilityOf: async (userIds) =>
        new Map(
          (
            await tx`SELECT user_id, visibility FROM radar.settings WHERE user_id = ANY(${[...userIds]}::uuid[])`
          ).map((row) => [
            /** @type {string} */ (row.userId),
            /** @type {string | null} */ (row.visibility),
          ]),
        ),
      /** @param {string} userId @param {string} visibility @param {Date} at */
      setVisibility: async (userId, visibility, at) => {
        await tx`INSERT INTO radar.settings (user_id, visibility, created_at, updated_at)
          VALUES (${userId}, ${visibility}, ${at}, ${at})
          ON CONFLICT (user_id) DO UPDATE SET visibility = EXCLUDED.visibility, updated_at = EXCLUDED.updated_at`;
      },
      /** @param {string} userId */
      erase: async (userId) => {
        await tx`DELETE FROM radar.settings WHERE user_id = ${userId}`;
      },
    },
    // Phase 29 (ADR 0135): staff-named campus areas (public places, no personal data).
    areas: {
      /** @param {string | null} clusterId */
      list: async (clusterId) =>
        /** @type {any[]} */ (
          clusterId
            ? await tx`SELECT id, cluster_id, name, cells, created_at, updated_at
                FROM radar.campus_areas WHERE cluster_id = ${clusterId} ORDER BY name, id`
            : await tx`SELECT id, cluster_id, name, cells, created_at, updated_at
                FROM radar.campus_areas ORDER BY cluster_id, name, id`
        ),
      /** @param {string} id */
      find: async (id) =>
        /** @type {any} */ (
          (
            await tx`SELECT id, cluster_id, name, cells, created_at, updated_at
              FROM radar.campus_areas WHERE id = ${id}`
          )[0]
        ) ?? null,
      /**
       * Creates or replaces an area. A different cluster for an existing id is refused by the
       * caller (an area never moves between campuses).
       * @param {{ id: string, clusterId: string, name: string, cells: string[], at: Date }} area
       */
      upsert: async ({ id, clusterId, name, cells, at }) =>
        /** @type {any} */ (
          (
            await tx`INSERT INTO radar.campus_areas (id, cluster_id, name, cells, created_at, updated_at)
              VALUES (${id}, ${clusterId}, ${name}, ${cells}, ${at}, ${at})
              ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, cells = EXCLUDED.cells,
                updated_at = EXCLUDED.updated_at
              RETURNING id, cluster_id, name, cells, created_at, updated_at`
          )[0]
        ),
      /** @param {string} id */
      remove: async (id) => (await tx`DELETE FROM radar.campus_areas WHERE id = ${id}`).count > 0,
    },
    zones: {
      /** @param {string} userId */
      list: async (userId) =>
        /** @type {{ id: string, cellHashes: Buffer[], keyId: number, createdAt: Date }[]} */ (
          /** @type {any} */ (
            await tx`SELECT id, cell_hashes, key_id, created_at FROM radar.private_zones
              WHERE user_id = ${userId} ORDER BY created_at, id`
          )
        ),
      /** @param {string} userId @param {string} id */
      find: async (userId, id) =>
        /** @type {{ id: string, createdAt: Date } | null} */ (
          /** @type {any} */ (
            (
              await tx`SELECT id, created_at FROM radar.private_zones
                WHERE user_id = ${userId} AND id = ${id}`
            )[0]
          ) ?? null
        ),
      /**
       * Serialises zone changes of one user (the maximum is checked under this lock).
       * @param {string} userId
       */
      lockUser: async (userId) => {
        await tx`SELECT pg_advisory_xact_lock(hashtextextended(${`radar:zones:${userId}`}, 0))`;
      },
      /** @param {{ id: string, userId: string, cellHashes: Buffer[], keyId: number, at: Date }} z */
      insert: async (z) => {
        await tx`INSERT INTO radar.private_zones (id, user_id, cell_hashes, key_id, created_at)
          VALUES (${z.id}, ${z.userId}, ${z.cellHashes}, ${z.keyId}, ${z.at})`;
      },
      /** @param {string} userId @param {string} id */
      remove: async (userId, id) =>
        (await tx`DELETE FROM radar.private_zones WHERE user_id = ${userId} AND id = ${id}`)
          .count === 1,
      /** @param {string} userId */
      erase: async (userId) => {
        await tx`DELETE FROM radar.private_zones WHERE user_id = ${userId}`;
      },
    },
    /**
     * The viewer's active matches among `ids`: person id → match id (from the published view).
     * @param {string} viewerId @param {readonly string[]} ids
     * @returns {Promise<Map<string, string>>}
     */
    matchesAmong: async (viewerId, ids) =>
      ids.length === 0
        ? new Map()
        : new Map(
            (
              await tx`SELECT id, CASE WHEN user_low = ${viewerId} THEN user_high ELSE user_low END AS other
                FROM matching.active_matches_v
                WHERE (user_low = ${viewerId} AND user_high = ANY(${[...ids]}::uuid[]))
                   OR (user_high = ${viewerId} AND user_low = ANY(${[...ids]}::uuid[]))`
            ).map((row) => [/** @type {string} */ (row.other), /** @type {string} */ (row.id)]),
          ),
    /** The user's campus cluster, from the published candidates view; null when not onboarded. */
    clusterOf: async (/** @type {string} */ userId) =>
      /** @type {string | null} */ (
        /** @type {any} */ (
          (await tx`SELECT cluster_id FROM profiles.candidates_v WHERE user_id = ${userId}`)[0]
        )?.clusterId ?? null
      ),
  };
}
