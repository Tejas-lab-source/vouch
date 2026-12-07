// @ts-check
import { createHmac } from 'node:crypto';

/**
 * Keyed functions for search (ADRs 0091, 0092): the stable pseudo-random tie-break of results, and
 * the hash of a filter set for the activity log. Both secrets are dedicated.
 * @param {string | undefined} rankSecret @param {string | undefined} logSecret
 */
export function createSearchCrypto(rankSecret, logSecret) {
  /** @param {string} secret @param {string} text */
  const hmac = (secret, text) => createHmac('sha256', secret).update(text).digest();
  return {
    ready: Boolean(rankSecret && logSecret),
    /**
     * A sort key in [0, 2^48) that is stable for one searcher, one target and one UTC day.
     * @param {string} viewerId @param {string} targetId @param {string} day
     */
    order: (viewerId, targetId, day) =>
      /** @type {Buffer} */ (
        hmac(/** @type {string} */ (rankSecret), `${viewerId}|${targetId}|${day}`)
      ).readUIntBE(0, 6),
    /**
     * A per-searcher, per-day seed for the database's own cut when more than the candidate cap
     * match (never the final order).
     * @param {string} viewerId @param {string} day
     */
    seed: (viewerId, day) =>
      /** @type {Buffer} */ (hmac(/** @type {string} */ (rankSecret), `seed|${viewerId}|${day}`))
        .toString('hex')
        .slice(0, 16),
    /** @param {string} canonical */
    shape: (canonical) => hmac(/** @type {string} */ (logSecret), `shape|${canonical}`),
  };
}
