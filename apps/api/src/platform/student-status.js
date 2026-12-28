// @ts-check
import { AppError } from './errors.js';

/**
 * Phase 30 (ADR 0141, owner decision D1, correction A2): the one server rule for "student
 * verified". An account is a verified student when it is active and verified by a college email
 * or an approved student ID (`identity.student_status_v`). A face-verified account is active but
 * not a verified student until a moderator approves its student ID.
 *
 * The status is always looked up on the server: a token's claims never decide it, so a token
 * from before Phase 30 (no `sv` claim) neither locks a student out nor lets anyone in.
 */

/**
 * The use cases behind the student-ID lock (owner decision D1 and decision 2): clubs and the
 * feed, the College Hub (campus), events, gossip, Radar and People Search. A prefix ends with a
 * dot (a whole module); anything else is one use case.
 */
export const STUDENT_ONLY = Object.freeze([
  'clubs.',
  'events.',
  'gossip.',
  'radar.',
  'search.',
  'identity.getMyCampus',
  'identity.setMyCampus',
  'identity.requestCampusChange',
  'identity.cancelCampusChange',
]);

/**
 * Use cases in those modules that stay open to everyone: switching location sharing off (a
 * safety rule: nobody is ever kept from stopping it) and the static events config.
 */
export const STUDENT_LOCK_EXEMPT = Object.freeze([
  'radar.disablePresence',
  'radar.stopSession',
  'events.config',
]);

/** @param {string} name */
export const isStudentOnly = (name) =>
  !STUDENT_LOCK_EXEMPT.includes(name) &&
  STUDENT_ONLY.some((p) => (p.endsWith('.') ? name.startsWith(p) : name === p));

/**
 * @typedef {object} StudentStatus
 * @property {boolean} studentVerified
 * @property {string | null} verificationMethod  null for an unknown account.
 */

/**
 * @param {{ db: Pick<import('./db.js').Database, 'read'> }} deps
 */
export function createStudentStatus({ db }) {
  /**
   * @param {string} userId
   * @returns {Promise<StudentStatus>}
   */
  async function of(userId) {
    const rows = await db.read(
      'platform',
      (tx) => tx`SELECT verification_method, student_verified
        FROM identity.student_status_v WHERE id = ${userId}`,
    );
    const row = /** @type {any} */ (rows[0]);
    return {
      studentVerified: row?.studentVerified === true,
      verificationMethod: row?.verificationMethod ?? null,
    };
  }

  /**
   * Which of these accounts are verified students (for lists and fan-outs).
   * @param {readonly string[]} userIds
   * @returns {Promise<Set<string>>}
   */
  async function verifiedAmong(userIds) {
    if (userIds.length === 0) return new Set();
    const rows = await db.read(
      'platform',
      (tx) => tx`SELECT id FROM identity.student_status_v
        WHERE id = ANY(${[...userIds]}::uuid[]) AND student_verified`,
    );
    return new Set(rows.map((/** @type {any} */ r) => r.id));
  }

  /**
   * Throws STUDENT_VERIFICATION_REQUIRED (with the "Upload student ID" action) unless the
   * account is a verified student.
   * @param {string} userId
   */
  async function require(userId) {
    const status = await of(userId);
    if (status.studentVerified) return;
    throw new AppError('STUDENT_VERIFICATION_REQUIRED', {
      details: { action: 'upload_student_id' },
    });
  }

  return { of, verifiedAmong, require };
}

/** @typedef {ReturnType<typeof createStudentStatus>} StudentStatusService */
