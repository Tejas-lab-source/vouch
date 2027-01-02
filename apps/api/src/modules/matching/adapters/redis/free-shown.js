// @ts-check

/** @param {string} uid @param {string} sessionId */
export const shownKey = (uid, sessionId) => `matching:free:shown:${uid}:${sessionId}`;

/**
 * Phase 34 (Free now): who the latest list showed the viewer, for this hour only. Only they can
 * be waved at. Replaced by each list; gone when the hour ends (the key carries its TTL).
 * @param {{ redis: import('ioredis').Redis }} deps
 */
export function createFreeShown({ redis }) {
  return {
    /**
     * @param {string} uid @param {string} sessionId @param {readonly string[]} ids
     * @param {number} ttlMs  Until the viewer's hour ends.
     */
    async save(uid, sessionId, ids, ttlMs) {
      const key = shownKey(uid, sessionId);
      const batch = redis.multi().del(key);
      if (ids.length > 0) batch.sadd(key, ...ids).pexpire(key, Math.max(1000, Math.ceil(ttlMs)));
      await batch.exec();
    },
    /** @param {string} uid @param {string} sessionId @param {string} id */
    async has(uid, sessionId, id) {
      return (await redis.sismember(shownKey(uid, sessionId), id)) === 1;
    },
  };
}

/** @typedef {ReturnType<typeof createFreeShown>} FreeShown */
