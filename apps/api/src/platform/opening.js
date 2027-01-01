// @ts-check
import { AppError } from './errors.js';

/**
 * Phase 33, Stage 6: a college's opening date (`platform.college_openings`, set by an admin).
 * Until it passes, the college's members can sign up and finish their profile, but Discover and
 * swiping answer FEATURE_DISABLED with `details.reason = 'not_open_yet'` and the date. No row
 * means open, exactly as before. Accounts are never made inactive by this rule.
 *
 * Cheap on the hot path: whether any college has a future date is cached for 30 seconds, so while
 * none has (the normal case) a deck read or a swipe costs no query. A user's date is cached for
 * 30 seconds too, so an admin's change reaches every API instance within half a minute.
 */

/** The use cases that wait for the opening date. */
export const WAITS_FOR_OPENING = Object.freeze([
  'discovery.getDeck',
  'matching.swipe',
  'matching.undoPass',
]);

const TTL_MS = 30_000;
const MAX_CACHED_USERS = 10_000;

/**
 * @param {{ db: Pick<import('./db.js').Database, 'read'>, now?: () => number }} deps
 */
export function createOpening({ db, now = Date.now }) {
  /** @type {{ at: number, any: boolean } | null} */
  let anyFuture = null;
  /** @type {Map<string, { at: number, opensAt: Date | null }>} */
  const users = new Map();

  async function anyUpcoming() {
    const t = now();
    if (anyFuture && t - anyFuture.at < TTL_MS) return anyFuture.any;
    const rows = await db.read(
      'platform',
      (tx) => tx`SELECT 1 FROM platform.college_openings_v WHERE opens_at > now() LIMIT 1`,
    );
    anyFuture = { at: t, any: rows.length > 0 };
    return anyFuture.any;
  }

  /**
   * The opening date of this user's college while it is still ahead, else null.
   * @param {string} userId
   * @returns {Promise<Date | null>}
   */
  async function forUser(userId) {
    if (!(await anyUpcoming())) return null;
    const t = now();
    const hit = users.get(userId);
    if (hit && t - hit.at < TTL_MS)
      return hit.opensAt && hit.opensAt.getTime() > t ? hit.opensAt : null;
    const rows = await db.read(
      'platform',
      (tx) => tx`SELECT o.opens_at FROM identity.active_users_v u
        JOIN platform.college_openings_v o ON o.college_id = u.college_id
        WHERE u.id = ${userId} AND o.opens_at > now()`,
    );
    const opensAt = /** @type {any} */ (rows[0])?.opensAt ?? null;
    if (users.size >= MAX_CACHED_USERS) users.clear();
    users.set(userId, { at: t, opensAt: opensAt ? new Date(opensAt) : null });
    return opensAt ? new Date(opensAt) : null;
  }

  /**
   * Throws FEATURE_DISABLED (reason `not_open_yet`, with the date) while the user's college has
   * not opened yet.
   * @param {string} userId
   */
  async function require(userId) {
    const opensAt = await forUser(userId);
    if (!opensAt) return;
    throw new AppError('FEATURE_DISABLED', {
      message: 'Your college opens soon.',
      details: { reason: 'not_open_yet', opensAt: opensAt.toISOString() },
    });
  }

  /** Forgets cached dates (after an admin change in this process). */
  function invalidate() {
    anyFuture = null;
    users.clear();
  }

  return { forUser, require, invalidate };
}

/** @typedef {ReturnType<typeof createOpening>} Opening */
