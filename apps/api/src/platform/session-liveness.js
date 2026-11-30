// @ts-check

/**
 * Live session checks on every authenticated request and socket event (ADR 0031, amending
 * ADRs 0017 and 0026). An access token is a 15-minute JWT; without this check a revoked
 * session would keep working until it expires.
 *
 * - **Revocation markers** (`identity:revoked:fam:{familyId}` → reason): written by identity
 *   right after it revokes sessions. They are checked first, so a revocation takes effect at
 *   once, on every process. They live a little longer than an access token can.
 * - **Live cache** (`identity:live:{sessionId}` → `1`): a positive answer from Postgres, kept
 *   `SESSION_REVOCATION_CACHE_SECONDS`. Markers beat it.
 * - **Fallback:** when Redis is unavailable, Postgres answers every check (slower, never wrong).
 */

/** Markers outlive any access token signed before the revocation (15 min + clock skew + grace). */
export const REVOCATION_MARKER_TTL_SECONDS = 20 * 60;

/** @param {string} familyId */
export const revokedFamilyKey = (familyId) => `identity:revoked:fam:${familyId}`;
/** @param {string} sessionId */
export const liveSessionKey = (sessionId) => `identity:live:${sessionId}`;

/**
 * @typedef {{ live: true } | { live: false, reason: string }} Liveness
 */

/**
 * @param {{
 *   redis: import('ioredis').Redis,
 *   ttlSeconds: number,
 *   check: ((sessionId: string, userId: string) => Promise<{ live: boolean, reason?: string | null }>) | null,
 *   logger?: import('pino').Logger,
 * }} options  `check` asks identity (Postgres). Null only when identity is not booted (tests).
 */
export function createSessionLiveness({ redis, ttlSeconds, check, logger }) {
  /** @param {string} sessionId @param {string} userId @returns {Promise<Liveness>} */
  const fromDatabase = async (sessionId, userId) => {
    if (!check) return { live: true };
    const answer = await check(sessionId, userId);
    return answer.live ? { live: true } : { live: false, reason: answer.reason ?? 'signed_out' };
  };

  return {
    /**
     * @param {{ userId: string, sessionId?: string, familyId?: string }} principal
     * @returns {Promise<Liveness>}
     */
    async check(principal) {
      const { userId, sessionId, familyId } = principal;
      if (!sessionId) return { live: false, reason: 'signed_out' };
      let marker = null;
      let cached = null;
      try {
        [marker, cached] = await redis.mget(
          familyId ? revokedFamilyKey(familyId) : `identity:revoked:none`,
          liveSessionKey(sessionId),
        );
      } catch (err) {
        logger?.warn({ err }, 'session check fell back to Postgres');
        return fromDatabase(sessionId, userId);
      }
      if (marker) return { live: false, reason: marker };
      if (cached === '1') return { live: true };
      const answer = await fromDatabase(sessionId, userId);
      if (answer.live) {
        await redis
          .set(liveSessionKey(sessionId), '1', 'EX', ttlSeconds)
          .catch((/** @type {unknown} */ err) =>
            logger?.warn({ err }, 'session cache write failed'),
          );
      }
      return answer;
    },
  };
}

/** @typedef {ReturnType<typeof createSessionLiveness>} SessionLiveness */

/**
 * Marks session families revoked, for every process at once. Called by identity after the
 * revocation commits. A Redis failure is logged: the Postgres fallback still refuses the
 * session once the live cache (at most `SESSION_REVOCATION_CACHE_SECONDS`) expires.
 * @param {import('ioredis').Redis} redis
 * @param {readonly string[]} familyIds
 * @param {string} reason
 * @param {import('pino').Logger} [logger]
 */
export async function markFamiliesRevoked(redis, familyIds, reason, logger) {
  if (familyIds.length === 0) return;
  try {
    const pipeline = redis.pipeline();
    for (const familyId of familyIds) {
      pipeline.set(revokedFamilyKey(familyId), reason, 'EX', REVOCATION_MARKER_TTL_SECONDS);
    }
    await pipeline.exec();
  } catch (err) {
    logger?.warn({ err, families: familyIds.length }, 'revocation markers not written');
  }
}
