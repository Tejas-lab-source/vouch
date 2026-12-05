// @ts-check
import { randomUUID } from 'node:crypto';
import { DECK, deckTtlSeconds } from '../../domain/deck.js';

/** @param {string} uid */
export const deckKey = (uid) => `discovery:deck:${uid}`;
/** @param {string} uid */
export const servedKey = (uid) => `discovery:served:${uid}`;
/** The build the deck came from, and each card's position in it (ADR 0054). */
/** @param {string} uid */
export const buildKey = (uid) => `discovery:deckbuild:${uid}`;
/** @param {string} uid */
export const positionsKey = (uid) => `discovery:deckpos:${uid}`;
/** @param {string} day @param {string} uid */
export const exposureKey = (day, uid) => `discovery:exposure:${day}:${uid}`;

/** Exposure counters outlive their day a little, so a late read still finds them. */
const EXPOSURE_TTL_SECONDS = 48 * 3600;

/**
 * `DeckStore` on Redis (ARCHITECTURE.md 7.4).
 * @param {{ redis: import('ioredis').Redis }} deps
 * @returns {import('../../ports.js').DeckStore}
 */
export function createDeckStore({ redis }) {
  return {
    write: async (uid, ids) => {
      // The served set is kept: it has its own 24-hour TTL, and a rebuild queued right after a
      // page was served (a refill) must not make those cards unswipeable (NOT_SERVED).
      const ttl = deckTtlSeconds();
      const batch = redis.multi().del(deckKey(uid), buildKey(uid), positionsKey(uid));
      if (ids.length > 0) {
        batch.rpush(deckKey(uid), ...ids).expire(deckKey(uid), ttl);
        batch.set(buildKey(uid), randomUUID(), 'EX', ttl);
        batch
          .hset(
            positionsKey(uid),
            ids.flatMap((id, i) => [id, String(i)]),
          )
          .expire(positionsKey(uid), ttl);
      }
      await batch.exec();
    },
    positions: async (uid, ids) => {
      if (ids.length === 0) return null;
      const [[, buildId], [, found]] = /** @type {[any, any][]} */ (
        await redis
          .multi()
          .get(buildKey(uid))
          .hmget(positionsKey(uid), ...ids)
          .exec()
      );
      if (!buildId || !Array.isArray(found) || found.some((v) => v === null)) return null;
      return { buildId, positions: found.map(Number) };
    },
    pop: async (uid, count) => {
      const [[, exists], [, ids]] = /** @type {[any, any][]} */ (
        await redis.multi().exists(deckKey(uid)).lpop(deckKey(uid), count).exec()
      );
      if (!exists) return null;
      return ids ?? [];
    },
    remaining: (uid) => redis.llen(deckKey(uid)),
    markServed: async (uid, ids) => {
      await redis
        .multi()
        .sadd(servedKey(uid), ...ids)
        .expire(servedKey(uid), DECK.ttlSeconds)
        .exec();
    },
    wasServed: async (uid, targetId) => (await redis.sismember(servedKey(uid), targetId)) === 1,
    remove: async (uid, otherId) => {
      await redis.lrem(deckKey(uid), 0, otherId);
    },
    drop: async (uid) => {
      await redis.del(deckKey(uid), buildKey(uid), positionsKey(uid));
    },
    exposure: async (ids, day) => {
      /** @type {Map<string, number>} */
      const counts = new Map();
      if (ids.length === 0) return counts;
      const values = await redis.mget(ids.map((id) => exposureKey(day, id)));
      values.forEach((value, i) => {
        const id = ids.at(i);
        if (id !== undefined && value !== null) counts.set(id, Number(value));
      });
      return counts;
    },
    countExposure: async (ids, day) => {
      const batch = redis.multi();
      for (const id of ids) {
        batch.incr(exposureKey(day, id)).expire(exposureKey(day, id), EXPOSURE_TTL_SECONDS);
      }
      await batch.exec();
    },
  };
}

/**
 * One-time marks (`SET NX EX`), used to accept a client signal once a day.
 * @param {{ redis: import('ioredis').Redis }} deps
 */
export function createMarks({ redis }) {
  return {
    /** True the first time a key is seen within its TTL. @param {string} key @param {number} ttlSeconds */
    firstTime: async (key, ttlSeconds) =>
      (await redis.set(key, '1', 'EX', ttlSeconds, 'NX')) === 'OK',
  };
}
