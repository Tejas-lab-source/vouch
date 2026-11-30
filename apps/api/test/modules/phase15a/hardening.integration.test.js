// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { jpegWithGps } from '../media/images.js';
import { COLLEGE_ID, startBackend } from '../phase10/harness.js';

/**
 * Phase 15A, Stage 6: role and abuse tests for the new surface. The Phase 14 matrix already
 * refuses no token, the wrong kind of token and a forged token on every contract route; these
 * add the roles (moderator vs admin), the pending-review allowlist, SMS pumping and the daily
 * cap, liveness-result replay and someone else's face check.
 */
describe('Phase 15A hardening', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {string} */
  let moderator;
  let n = 0;
  const ID = '01900000-0000-7000-8000-000000000000';

  beforeAll(async () => {
    b = await startBackend({ SMS_DAILY_CAP: '4' });
    moderator = await (await b.createStaff('moderator')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  const pathTwo = () =>
    b.signUp({
      email: `hard-${++n}-${Date.now()}@personal.example.com`,
      verification: 'id_card',
      collegeId: COLLEGE_ID,
    });

  it('admin-only Phase 15A routes refuse a moderator', async () => {
    const routes = /** @type {[string, string, unknown?][]} */ ([
      ['GET', '/v1/admin/lawful-requests'],
      [
        'POST',
        '/v1/admin/lawful-requests',
        {
          userId: 'u_nobody0000000000000000',
          authority: 'a',
          reference: 'r',
          legalBasis: 'b',
          scope: ['account'],
        },
      ],
      ['POST', `/v1/admin/lawful-requests/${ID}/decision`, { decision: 'approve', note: 'x' }],
      ['GET', `/v1/admin/lawful-requests/${ID}/package`],
      ['POST', `/v1/admin/lawful-requests/${ID}/close`, { note: 'x' }],
      ['GET', '/v1/admin/grievances'],
      ['POST', `/v1/admin/grievances/${ID}/resolution`, { outcome: 'resolved', note: 'x' }],
    ]);
    for (const [method, path, body] of routes) {
      const res = await b.call(method, path, { token: moderator, ...(body ? { body } : {}) });
      expect(res.status, `${method} ${path}`).toBe(403);
    }
    // Moderators keep the Stage 4 queues.
    for (const path of [
      '/v1/admin/appeals',
      '/v1/admin/chat-flags',
      '/v1/admin/verification-requests',
    ]) {
      expect((await b.call('GET', path, { token: moderator })).status, path).toBe(200);
    }
  });

  it('an account waiting for review reaches only its verification steps', async () => {
    const user = await pathTwo();
    expect(user.status).toBe('pending_review');
    for (const [method, path] of [
      ['GET', '/v1/deck'],
      ['GET', '/v1/me/profile'],
      ['GET', '/v1/me/warnings'],
      ['POST', '/v1/reports'],
    ]) {
      const res = await b.call(method, path, {
        token: user.token,
        ...(method === 'POST' ? { body: {} } : {}),
      });
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(res.body.error.code).toBe('ACCOUNT_PENDING_REVIEW');
    }
    expect((await b.call('GET', '/v1/verification/status', { token: user.token })).status).toBe(
      200,
    );
  });

  it('SMS pumping: one number gets 3 codes an hour; the daily cap pauses all codes (fails closed)', async () => {
    const user = await pathTwo();
    const send = (/** @type {string} */ phone, /** @type {any} */ who = user) =>
      b.call('POST', '/v1/auth/phone/otp', { token: who.token, body: { phone } });
    for (let i = 0; i < 3; i += 1) expect((await send('9876500001')).status).toBe(200);
    const pumped = await send('9876500001');
    expect(pumped.status).toBe(429);
    // SMS_DAILY_CAP=4 here: one more code goes out, then every number is refused.
    const other = await pathTwo();
    expect((await send('9876500002', other)).status).toBe(200);
    const capped = await send('9876500003', other);
    expect(capped.status).toBe(503);
    expect(capped.body.error.code).toBe('TEMPORARILY_UNAVAILABLE');
    expect(b.sms.filter((s) => s.to === '+919876500003')).toHaveLength(0);
  });

  it('liveness results are read once (a replay answers the stored outcome) and nobody else can use a face check', async () => {
    const owner = await pathTwo();
    const intruder = await pathTwo();
    // Owner's steps up to the face check (the phone step is skipped through the database:
    // the SMS cap above is spent).
    await b.infra.admin`UPDATE identity.users SET phone_verified_at = now() WHERE id = ${owner.id}`;
    const bytes = await jpegWithGps({ width: 600, height: 800 });
    const created = await b.call('POST', '/v1/verification/reference-photo/uploads', {
      token: owner.token,
      body: { photo: { contentType: 'image/jpeg', sizeBytes: bytes.length } },
    });
    const put = await fetch(created.body.photo.url, {
      method: 'PUT',
      headers: created.body.photo.headers,
      body: bytes,
    });
    expect(put.status).toBe(200);
    await b.call('POST', '/v1/verification/reference-photo', {
      token: owner.token,
      body: { uploadId: created.body.uploadId },
    });
    const started = await b.call('POST', '/v1/verification/face-check', {
      token: owner.token,
      body: {},
    });
    expect(started.status).toBe(201);
    const id = started.body.faceCheckId;
    const result = (/** @type {any} */ who, /** @type {string} */ simulate) =>
      b.call('POST', `/v1/verification/face-check/${id}/result`, {
        token: who.token,
        body: { simulate },
      });

    // Someone else cannot complete (or learn about) this check.
    const stolen = await result(intruder, 'pass');
    expect([403, 404]).toContain(stolen.status);
    const failed = await result(owner, 'spoof');
    expect(failed.body.status).toBe('failed');
    // Replaying with a "better" simulated outcome changes nothing.
    const replay = await result(owner, 'pass');
    expect(replay.body.status).toBe('failed');
    const [row] = await b.infra
      .admin`SELECT status, frame_key FROM safety.face_checks WHERE id = ${id}`;
    expect(row).toMatchObject({ status: 'failed', frame_key: null });
  });
});
