// @ts-check
import { ENDPOINTS } from '@vouch/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS, eventually } from '../../platform/helpers.js';
import { startBackend, WAIT_MS, FACE_NOTICE } from '../phase10/harness.js';
import { STUDENT_LOCK_EXEMPT } from '../../../src/platform/student-status.js';

/** The modules whose every user endpoint needs a verified student (owner decision D1). */
const LOCKED_MODULES = new Set(['clubs', 'events', 'gossip', 'radar', 'search']);
/** College Hub endpoints in identity (the campus use cases). */
const CAMPUS_PATHS = new Set(['/v1/me/campus', '/v1/me/campus/change-request']);
/** Endpoints that stay open (see STUDENT_LOCK_EXEMPT). */
const OPEN = new Set([
  '/v1/radar/presence:DELETE',
  '/v1/radar/session:DELETE',
  '/v1/events/config:GET',
]);

/**
 * Phase 30, Stage 4 (ADR 0141): the student-ID lock and old tokens (owner correction A2).
 * - Access matrix: every user endpoint of clubs (and the feed), events, gossip, Radar, People
 *   Search and the College Hub refuses a face-verified account with STUDENT_VERIFICATION_REQUIRED
 *   and the "Upload student ID" action, before any data is read.
 * - The status is looked up on the server: a token without `sv` (from before Phase 30) neither
 *   locks a college or ID student out nor lets a face account in; a forged `sv: true` is ignored.
 * - Profile, discovery, likes, matches, chat, safety and settings stay open to face accounts.
 */
describe('Student-ID lock (Phase 30)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {any} */
  let face;
  /** @type {any} */
  let student;

  beforeAll(async () => {
    b = await startBackend({
      ...FACE_NOTICE,
      APP_MIN_SUPPORTED_VERSION: '1.1.0',
      RATE_LIMIT_SIGNUP_PHONE_IP_HOUR: '1000',
      RATE_LIMIT_OTP_IP_HOUR: '1000',
      RATE_LIMIT_VERIFY_IP_15M: '1000',
    });
    face = await b.signUpFace();
    // Activation is the face check's job (Stage 3 tests); here the account is simply active.
    await b.infra.admin`UPDATE identity.users SET status = 'active' WHERE id = ${face.id}`;
    face.token = await refreshed(face);
    student = await b.signUp();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {string} jwt */
  const claimsOf = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());

  /**
   * A token like one from before Phase 30 (no `sv`), or with a forged `sv`, for the user's real
   * session (the live-session check still applies). @param {any} user @param {object} [extra]
   */
  const tokenLike = (user, extra = {}) => {
    const { sid, fid } = claimsOf(user.token);
    return b.keys.sign({ sub: user.id, sid, ...(fid ? { fid } : {}), ...extra });
  };

  /** A rotated access token for an account whose status changed. @param {any} user */
  async function refreshed(user) {
    const res = await b.call('POST', '/v1/auth/refresh', {
      body: { refreshToken: user.refreshToken },
    });
    expect(res.status).toBe(200);
    user.refreshToken = res.body.tokens.refreshToken;
    return /** @type {string} */ (res.body.tokens.accessToken);
  }

  /** A value for a path parameter the route accepts (most ids are UUIDv7). */
  const paramValue = () => '01890a5d-ac96-774b-bcce-b302099a8057';

  /** @param {any} endpoint */
  const pathOf = (endpoint) => endpoint.path.replace(/\{[^}]+\}/g, () => paramValue());

  /** @param {any} endpoint */
  const lockedEndpoint = (endpoint) =>
    endpoint.auth === 'user' &&
    !OPEN.has(`${endpoint.path}:${endpoint.method}`) &&
    (LOCKED_MODULES.has(endpoint.module) || CAMPUS_PATHS.has(endpoint.path));

  it('the exempt list is small and only turns things off', () => {
    expect([...STUDENT_LOCK_EXEMPT].sort()).toEqual(
      ['events.config', 'radar.disablePresence', 'radar.stopSession'].sort(),
    );
  });

  it('every locked endpoint refuses a face account before reading anything (access matrix)', async () => {
    const locked = ENDPOINTS.filter(lockedEndpoint);
    expect(locked.length).toBeGreaterThan(80);
    /** @type {string[]} */
    const wrong = [];
    let refused = 0;
    let invalidInput = 0;
    for (const endpoint of locked) {
      const res = await b.call(endpoint.method, pathOf(endpoint), {
        token: face.token,
        ...(['POST', 'PUT', 'PATCH'].includes(endpoint.method) ? { body: {} } : {}),
      });
      const code = res.body?.error?.code;
      if (res.status === 403 && code === 'STUDENT_VERIFICATION_REQUIRED') {
        expect(res.body.error.details).toEqual({ action: 'upload_student_id' });
        refused += 1;
      } else if (res.status === 400 && code === 'VALIDATION_FAILED') {
        // The route rejected the empty input before the use case ran: nothing was read.
        invalidInput += 1;
      } else {
        wrong.push(`${endpoint.method} ${endpoint.path} → ${res.status} ${code}`);
      }
    }
    expect(wrong).toEqual([]);
    // Most endpoints are reached with an empty input; each of those is refused by the lock.
    expect(refused).toBeGreaterThan(locked.length / 2);
    expect(refused + invalidInput).toBe(locked.length);
  });

  it('the same endpoints never answer STUDENT_VERIFICATION_REQUIRED to a college student', async () => {
    for (const endpoint of ENDPOINTS.filter(lockedEndpoint)) {
      const res = await b.call(endpoint.method, pathOf(endpoint), {
        token: student.token,
        ...(['POST', 'PUT', 'PATCH'].includes(endpoint.method) ? { body: {} } : {}),
      });
      expect(res.body?.error?.code, `${endpoint.method} ${endpoint.path}`).not.toBe(
        'STUDENT_VERIFICATION_REQUIRED',
      );
    }
  });

  it('a face account keeps profile, discovery, likes, matches, chat, safety and settings', async () => {
    for (const path of [
      '/v1/me/profile',
      '/v1/deck',
      '/v1/likes',
      '/v1/matches',
      '/v1/conversations',
      '/v1/blocks',
      '/v1/me/notification-preferences',
      '/v1/verification/status',
    ]) {
      const res = await b.call('GET', path, { token: face.token });
      expect(res.body?.error?.code, path).not.toBe('STUDENT_VERIFICATION_REQUIRED');
      expect(res.status, path).not.toBe(401);
    }
  });

  it('old tokens (no sv) and forged claims: the server decides (A2)', async () => {
    const probe = (/** @type {string} */ token) => b.call('GET', '/v1/club-directory', { token });
    const idStudent = await b.signUp();
    await b.infra.admin`UPDATE identity.users SET verification_method = 'id_card'
      WHERE id = ${idStudent.id}`;

    for (const [who, user, allowed] of /** @type {const} */ ([
      ['college_email', student, true],
      ['id_card', idStudent, true],
      ['face', face, false],
    ])) {
      const old = await tokenLike(user); // signed like a pre-Phase 30 token: no sv claim
      const forgedYes = await tokenLike(user, { sv: true });
      const forgedNo = await tokenLike(user, { sv: false });
      for (const token of [old, forgedYes, forgedNo]) {
        const res = await probe(token);
        const locked = res.body?.error?.code === 'STUDENT_VERIFICATION_REQUIRED';
        expect(locked, who).toBe(!allowed);
      }
    }
  });

  it('new tokens carry the sv hint; the status endpoint tells the client what to show', async () => {
    const claims = claimsOf;
    expect(claims(student.token).sv).toBe(true);
    const fresh = await b.signUpFace();
    expect(claims(fresh.token).sv).toBe(false);

    const mine = await b.call('GET', '/v1/me/student-status', { token: face.token });
    expect(mine.body).toEqual({
      studentVerified: false,
      verificationMethod: 'face',
      action: 'upload_student_id',
    });
    const theirs = await b.call('GET', '/v1/me/student-status', { token: student.token });
    expect(theirs.body).toEqual({
      studentVerified: true,
      verificationMethod: 'college_email',
      action: null,
    });
  });

  it('becoming a verified student unlocks at once, without signing in again', async () => {
    const user = await b.signUpFace();
    await b.infra.admin`UPDATE identity.users SET status = 'active' WHERE id = ${user.id}`;
    const token = await refreshed(user);
    expect((await b.call('GET', '/v1/club-directory', { token })).body?.error?.code).toBe(
      'STUDENT_VERIFICATION_REQUIRED',
    );
    await b.infra.admin`UPDATE identity.users SET verification_method = 'id_card'
      WHERE id = ${user.id}`;
    await eventually(async () => {
      const res = await b.call('GET', '/v1/club-directory', { token });
      return res.body?.error?.code !== 'STUDENT_VERIFICATION_REQUIRED' ? res : null;
    }, WAIT_MS);
  });

  it('a face account is never found in People Search', async () => {
    const rows = await b.infra.admin`SELECT 1 FROM identity.student_status_v
      WHERE id = ${face.id} AND student_verified`;
    expect(rows).toHaveLength(0);
  });
});
