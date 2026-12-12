// @ts-check
import { randomUUID } from 'node:crypto';
import { DECK, deckTtlSeconds } from '../../domain/deck.js';
import { decodeReasons } from '../../domain/reasons.js';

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

/** Phase 24 (ADR 0114): the discovery settings version a deck was built for. */
/** @param {string} uid */
export const versionKey = (uid) => `discovery:deckver:${uid}`;
/** Phase 24: the lowest version a deck may still be written for (raised by a settings change). */
/** @param {string} uid */
export const minVersionKey = (uid) => `discovery:minver:${uid}`;
const MIN_VERSION_TTL_SECONDS = 48 * 3600;

/**
 * Replaces a deck only when it was built for a settings version at least the current minimum
 * (compare-and-set, ADR 0114). KEYS: deck, build, positions, version, minversion.
 * ARGV: ttl, buildId, version, n, ids (n), position values (n). Returns 1 written, 0 stale.
 */
const WRITE_DECK = `
local minv = tonumber(redis.call('GET', KEYS[5]) or '-1')
local v = tonumber(ARGV[3])
if minv > v then return 0 end
redis.call('DEL', KEYS[1], KEYS[2], KEYS[3], KEYS[4])
local n = tonumber(ARGV[4])
if n > 0 then
  for i = 1, n do
    redis.call('RPUSH', KEYS[1], ARGV[4 + i])
    redis.call('HSET', KEYS[3], ARGV[4 + i], ARGV[4 + n + i])
  end
  redis.call('EXPIRE', KEYS[1], ARGV[1])
  redis.call('EXPIRE', KEYS[3], ARGV[1])
  redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[1])
  redis.call('SET', KEYS[4], ARGV[3], 'EX', ARGV[1])
end
return 1
`;

/** Raises the minimum version (never lowers it) and drops the deck. KEYS: minversion, deck, build, positions, version. */
const INVALIDATE = `
local cur = tonumber(redis.call('GET', KEYS[1]) or '-1')
if tonumber(ARGV[1]) > cur then redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2]) end
redis.call('DEL', KEYS[2], KEYS[3], KEYS[4], KEYS[5])
return 1
`;

/** Exposure counters outlive their day a little, so a late read still finds them. */
const EXPOSURE_TTL_SECONDS = 48 * 3600;

/**
 * `DeckStore` on Redis (ARCHITECTURE.md 7.4).
 * @param {{ redis: import('ioredis').Redis }} deps
 * @returns {import('../../ports.js').DeckStore}
 */
export function createDeckStore({ redis }) {
  return {
    write: async (uid, ids, extras = {}) => {
      // The served set is kept: it has its own 24-hour TTL, and a rebuild queued right after a
      // page was served (a refill) must not make those cards unswipeable (NOT_SERVED).
      const ttl = deckTtlSeconds();
      if (extras.version !== undefined) {
        // Phase 24 (ADR 0114): written only if no newer settings version exists.
        const written = await redis.eval(
          WRITE_DECK,
          5,
          deckKey(uid),
          buildKey(uid),
          positionsKey(uid),
          versionKey(uid),
          minVersionKey(uid),
          String(ttl),
          randomUUID(),
          String(extras.version),
          String(ids.length),
          ...ids,
          ...ids.map((_, i) => `${i}|${extras.slots?.at(i) ?? 0}|${extras.why?.at(i) ?? ''}`),
        );
        return Number(written) === 1;
      }
      const batch = redis
        .multi()
        .del(deckKey(uid), buildKey(uid), positionsKey(uid), versionKey(uid));
      if (ids.length > 0) {
        batch.rpush(deckKey(uid), ...ids).expire(deckKey(uid), ttl);
        batch.set(buildKey(uid), randomUUID(), 'EX', ttl);
        batch
          .hset(
            positionsKey(uid),
            // position | slot | reasons (compact), Phase 17.
            ids.flatMap((id, i) => [
              id,
              `${i}|${extras.slots?.at(i) ?? 0}|${extras.why?.at(i) ?? ''}`,
            ]),
          )
          .expire(positionsKey(uid), ttl);
      }
      await batch.exec();
      return true;
    },
    popWithVersion: async (uid, count) => {
      const [[, exists], [, ids], [, version]] = /** @type {[any, any][]} */ (
        await redis
          .multi()
          .exists(deckKey(uid))
          .lpop(deckKey(uid), count)
          .get(versionKey(uid))
          .exec()
      );
      if (!exists) return null;
      // A deck written before Phase 24 has no version: it was built for version 0.
      return { ids: ids ?? [], version: version === null ? 0 : Number(version) };
    },
    invalidate: async (uid, version) => {
      await redis.eval(
        INVALIDATE,
        5,
        minVersionKey(uid),
        deckKey(uid),
        buildKey(uid),
        positionsKey(uid),
        versionKey(uid),
        String(version),
        String(MIN_VERSION_TTL_SECONDS),
      );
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
      /** @type {string[][]} */
      const parts = found.map((v) => String(v).split('|'));
      return {
        buildId,
        positions: parts.map((p) => Number(p[0])),
        slots: parts.map((p) => (p[1] === '1' ? 1 : 0)),
        why: parts.map((p) => decodeReasons(p.slice(2).join('|'))),
      };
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
      await redis.del(deckKey(uid), buildKey(uid), positionsKey(uid), versionKey(uid));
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
