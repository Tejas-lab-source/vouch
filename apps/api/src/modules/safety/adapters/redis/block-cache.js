// @ts-check

/** Marks a set as loaded from Postgres; ids are UUIDs, so it can never collide with one. */
export const LOADED = '*loaded*';

/** @param {string} userId */
export const blockedKey = (userId) => `safety:blocked:${userId}`;

/**
 * Phase 27: a loaded set lives 7 days from its last write, so sets of people who stopped using
 * the app do not stay in Redis forever (the Key Value instance never evicts). An expired set
 * simply reloads from Postgres, the source of truth.
 */
export const BLOCK_CACHE_TTL_SECONDS = 7 * 24 * 3600;

/**
 * `BlockCache` on Redis sets (Postgres is the source of truth, and a wiped or expired set simply
 * reloads). Loading only adds members, so it can never undo a concurrent block.
 * @param {{ redis: import('ioredis').Redis }} deps
 * @returns {import('../../ports.js').BlockCache}
 */
export function createBlockCache({ redis }) {
  return {
    add: async (a, b) => {
      await redis
        .multi()
        .sadd(blockedKey(a), b)
        .expire(blockedKey(a), BLOCK_CACHE_TTL_SECONDS)
        .sadd(blockedKey(b), a)
        .expire(blockedKey(b), BLOCK_CACHE_TTL_SECONDS)
        .exec();
    },
    forget: async (a, b) => {
      await redis.del(blockedKey(a), blockedKey(b));
    },
    members: async (userId) => {
      try {
        const members = await redis.smembers(blockedKey(userId));
        if (!members.includes(LOADED)) return null;
        return new Set(members.filter((m) => m !== LOADED));
      } catch {
        return null; // Redis unavailable: callers fall back to Postgres.
      }
    },
    load: async (userId, others) => {
      await redis
        .multi()
        .sadd(blockedKey(userId), LOADED, ...others)
        .expire(blockedKey(userId), BLOCK_CACHE_TTL_SECONDS)
        .exec();
    },
  };
}
