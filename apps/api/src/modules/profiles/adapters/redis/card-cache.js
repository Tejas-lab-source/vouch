// @ts-check

/** Cards are cached for an hour; every change invalidates the entry, and the deck build warms it (ADR 0063). */
export const CARD_TTL_SECONDS = 3600;

/** @param {string} userId */
export const cardKey = (userId) => `profiles:card:v2:${userId}`;

/**
 * Phase 33: a per-person version, bumped by every invalidation. A card is stored only if the
 * version is still the one read before the card was built, so a build that read the profile
 * before a change committed can never put the old card back after the change invalidated it
 * (for example a profile just made private showing its full card to strangers for an hour).
 * @param {string} userId
 */
export const cardVersionKey = (userId) => `profiles:card:ver:${userId}`;

/** Kept longer than any build takes; an expired version reads as "0", which only skips a store. */
const VERSION_TTL_SECONDS = 2 * CARD_TTL_SECONDS;

/** SET the card only while the version is unchanged. KEYS: card, version. ARGV: json, version, ttl. */
const SET_IF_VERSION = `if (redis.call('GET', KEYS[2]) or '0') == ARGV[2] then
  redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[3])
  return 1
end
return 0`;

/**
 * `CardCache` on Redis. Fails open: if Redis is unavailable, cards are built from Postgres.
 * @param {{ redis: import('ioredis').Redis, logger: import('pino').Logger }} deps
 * @returns {import('../../ports.js').CardCache}
 */
export function createCardCache({ redis, logger }) {
  /** @param {string} op @param {unknown} err */
  const warn = (op, err) => logger.warn({ err, op }, 'card cache unavailable');
  return {
    async getMany(userIds) {
      /** @type {Map<string, unknown>} */
      const found = new Map();
      /** @type {Map<string, string>} */
      const versions = new Map();
      if (userIds.length === 0) return { found, versions };
      try {
        const values = await redis.mget([...userIds.map(cardKey), ...userIds.map(cardVersionKey)]);
        userIds.forEach((id, i) => {
          const value = values.at(i);
          if (value !== null && value !== undefined) found.set(id, JSON.parse(value));
          versions.set(id, values.at(userIds.length + i) ?? '0');
        });
      } catch (err) {
        warn('get', err);
      }
      return { found, versions };
    },
    async setMany(cards) {
      if (cards.length === 0) return;
      try {
        const batch = redis.multi();
        for (const { userId, card, version } of cards) {
          // No version read (Redis was down at read time): do not store; the next read builds.
          if (version === undefined) continue;
          batch.eval(
            SET_IF_VERSION,
            2,
            cardKey(userId),
            cardVersionKey(userId),
            JSON.stringify(card),
            version,
            CARD_TTL_SECONDS,
          );
        }
        await batch.exec();
      } catch (err) {
        warn('set', err);
      }
    },
    async invalidate(userId) {
      try {
        await redis
          .multi()
          .del(cardKey(userId))
          .incr(cardVersionKey(userId))
          .expire(cardVersionKey(userId), VERSION_TTL_SECONDS)
          .exec();
      } catch (err) {
        warn('invalidate', err);
      }
    },
  };
}
