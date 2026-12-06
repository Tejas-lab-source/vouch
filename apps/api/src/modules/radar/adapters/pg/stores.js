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
        /** @type {{ visibility: string | null } | null} */ (
          /** @type {any} */ (
            (await tx`SELECT visibility FROM radar.settings WHERE user_id = ${userId}`)[0]
          ) ?? null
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
    /** The user's campus cluster, from the published candidates view; null when not onboarded. */
    clusterOf: async (/** @type {string} */ userId) =>
      /** @type {string | null} */ (
        /** @type {any} */ (
          (await tx`SELECT cluster_id FROM profiles.candidates_v WHERE user_id = ${userId}`)[0]
        )?.clusterId ?? null
      ),
  };
}
