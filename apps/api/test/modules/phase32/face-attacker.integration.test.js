// @ts-check
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { jpegWithGps } from '../media/images.js';
import { FACE_NOTICE, startBackend } from '../phase10/harness.js';

/**
 * Phase 32 (ADR 0145): the no-phone face route reviewed as an attacker, on the real stack. Steps
 * cannot be skipped through the API, another person's check or link cannot be used, results
 * cannot be replayed, one link opens one session even when raced, someone else's photo does not
 * pass, and no email, token, link or face data reaches the logs.
 */
describe('face sign-up under attack (Phase 32)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  let width = 1300;
  /** Every log line the backend wrote, at debug level. @type {string[]} */
  const logs = [];

  beforeAll(async () => {
    const logStream = new Writable({
      write(chunk, _enc, done) {
        logs.push(chunk.toString());
        done();
      },
    });
    b = await startBackend(
      {
        ...FACE_NOTICE,
        APP_MIN_SUPPORTED_VERSION: '1.1.0',
        SMS_PROVIDER: 'off',
        FACE_SIGNUP_PHONE_REQUIRED: 'false',
        RATE_LIMIT_OTP_IP_HOUR: '1000',
        RATE_LIMIT_VERIFY_IP_15M: '1000',
        RATE_LIMIT_FACE_SIGNUP_IP_DAY: '1000',
      },
      { logStream },
    );
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {any} user */
  async function addReference(user) {
    const bytes = await jpegWithGps({ width: ++width, height: 800 });
    const created = await b.call('POST', '/v1/verification/reference-photo/uploads', {
      token: user.token,
      body: { photo: { contentType: 'image/jpeg', sizeBytes: bytes.length } },
    });
    await fetch(created.body.photo.url, {
      method: 'PUT',
      headers: created.body.photo.headers,
      body: bytes,
    });
    const stored = await b.call('POST', '/v1/verification/reference-photo', {
      token: user.token,
      body: { uploadId: created.body.uploadId },
    });
    expect(stored.status).toBe(201);
  }
  const start = (/** @type {any} */ user) =>
    b.call('POST', '/v1/verification/face-check', { token: user.token, body: {} });
  const result = (/** @type {any} */ user, /** @type {string} */ id, simulate = 'pass') =>
    b.call('POST', `/v1/verification/face-check/${id}/result`, {
      token: user.token,
      body: { simulate },
    });
  const statusOf = async (/** @type {string} */ id) =>
    (await b.infra.admin`SELECT status FROM identity.users WHERE id = ${id}`)[0]?.status;
  /** A one-time link for the user, and its token. @param {any} user */
  async function link(user) {
    const made = await b.call('POST', '/v1/verification/face-check/web-link', {
      token: user.token,
      body: {},
    });
    expect(made.status).toBe(201);
    return /** @type {string} */ (new URL(made.body.url).hash.replace('#token=', ''));
  }

  it('cannot skip the reference photo: no check is read without it, nobody is activated', async () => {
    const user = await b.signUpFaceNoPhone();
    const started = await start(user);
    if (started.status === 201) {
      const done = await result(user, started.body.faceCheckId);
      expect(done.status).toBe(400);
      expect(done.body.error.code).toBe('VERIFICATION_STEP_MISSING');
    } else {
      expect(started.body.error.code).toBe('VERIFICATION_STEP_MISSING');
    }
    expect(await statusOf(user.id)).not.toBe('active');
  });

  it("cannot read or finish another person's check", async () => {
    const owner = await b.signUpFaceNoPhone();
    const attacker = await b.signUpFaceNoPhone();
    await addReference(owner);
    await addReference(attacker);
    const started = await start(owner);
    const stolen = await result(attacker, started.body.faceCheckId);
    expect(stolen.status).toBe(404);
    expect(await statusOf(attacker.id)).not.toBe('active');
    expect(await statusOf(owner.id)).not.toBe('active');
  });

  it("someone else's face against the reference photo fails, and the account stays waiting", async () => {
    const user = await b.signUpFaceNoPhone();
    await addReference(user);
    const started = await start(user);
    const done = await result(user, started.body.faceCheckId, 'other_face');
    expect(done.body.status).toBe('failed');
    expect(await statusOf(user.id)).not.toBe('active');
    // Replaying the same check with a "pass" changes nothing: a result is read once.
    const replay = await result(user, started.body.faceCheckId, 'pass');
    expect(replay.body.status).toBe('failed');
    expect(await statusOf(user.id)).not.toBe('active');
  });

  it('a link opens exactly one session even when raced, and cannot be reused', async () => {
    const user = await b.signUpFaceNoPhone();
    await addReference(user);
    const token = await link(user);
    const before = (
      await b.infra
        .admin`SELECT count(*)::int AS n FROM safety.face_checks WHERE user_id = ${user.id}`
    )[0].n;
    const raced = await Promise.all(
      [1, 2, 3].map(() =>
        b.call('POST', '/v1/verification/face-check/link/start', { body: { token } }),
      ),
    );
    const ok = raced.filter((r) => r.status === 201);
    expect(ok).toHaveLength(1);
    for (const r of raced.filter((x) => x.status !== 201))
      expect(r.body.error.code).toBe('SECURITY_LINK_INVALID');
    const after = (
      await b.infra
        .admin`SELECT count(*)::int AS n FROM safety.face_checks WHERE user_id = ${user.id}`
    )[0].n;
    expect(after).toBe(before + 1);

    const faceCheckId = ok[0].body.faceCheckId;
    const done = await b.call('POST', '/v1/verification/face-check/link/result', {
      body: { token, faceCheckId, simulate: 'pass' },
    });
    expect(done.body.status).toBe('passed');
    // Used once: neither a new start nor a second result is accepted.
    for (const [path, body] of /** @type {const} */ ([
      ['/v1/verification/face-check/link/start', { token }],
      ['/v1/verification/face-check/link/result', { token, faceCheckId, simulate: 'pass' }],
    ])) {
      const again = await b.call('POST', path, { body });
      expect(again.body.error.code).toBe('SECURITY_LINK_INVALID');
    }
    // A guessed token is refused the same way.
    const guess = await b.call('POST', '/v1/verification/face-check/link/start', {
      body: { token: 'A'.repeat(token.length) },
    });
    expect(guess.body.error.code).toBe('SECURITY_LINK_INVALID');
  });

  it("a link cannot finish another person's check", async () => {
    const owner = await b.signUpFaceNoPhone();
    const attacker = await b.signUpFaceNoPhone();
    await addReference(owner);
    await addReference(attacker);
    const theirs = await start(owner);
    const token = await link(attacker);
    const wrong = await b.call('POST', '/v1/verification/face-check/link/result', {
      body: { token, faceCheckId: theirs.body.faceCheckId, simulate: 'pass' },
    });
    expect(wrong.body.error.code).toBe('SECURITY_LINK_INVALID');
    expect(await statusOf(owner.id)).not.toBe('active');
  });

  it('writes no email, token, link or face data to the logs', async () => {
    const user = await b.signUpFaceNoPhone();
    await addReference(user);
    const token = await link(user);
    const started = await b.call('POST', '/v1/verification/face-check/link/start', {
      body: { token },
    });
    await b.call('POST', '/v1/verification/face-check/link/result', {
      body: { token, faceCheckId: started.body.faceCheckId, simulate: 'pass' },
    });
    const text = logs.join('');
    expect(text.length).toBeGreaterThan(0);
    for (const secret of [user.email, user.token, user.refreshToken, token, user.deviceId]) {
      expect(text.includes(secret), 'a secret value reached the logs').toBe(false);
    }
    expect(text).not.toMatch(/"similarity":\s*\d/);
    expect(text).not.toMatch(/verification\/frames\/[^"]*\.enc/);
    expect(text).not.toMatch(/VOUCH-DEV-FACE/);
  });
});
