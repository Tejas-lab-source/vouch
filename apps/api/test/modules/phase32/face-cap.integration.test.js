// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { jpegWithGps } from '../media/images.js';
import { startBackend, FACE_NOTICE } from '../phase10/harness.js';

/**
 * Phase 32 (ADR 0145): FACE_DAILY_CAP, the service-wide daily limit on live face-check sessions.
 * It is counted before AWS is called, on every entry point (sign-up, the phone link, a
 * moderator's request share one start), fails closed, survives Redis losing its data, and sets
 * the `vouch_face_cap_reached` alert.
 */
describe('face checks: the service-wide daily cap (Phase 32)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  let width = 900;
  const CAP = 3;

  beforeAll(async () => {
    b = await startBackend({
      ...FACE_NOTICE,
      APP_MIN_SUPPORTED_VERSION: '1.1.0',
      SMS_PROVIDER: 'off',
      FACE_SIGNUP_PHONE_REQUIRED: 'false',
      FACE_DAILY_CAP: String(CAP),
      RATE_LIMIT_OTP_IP_HOUR: '1000',
      RATE_LIMIT_VERIFY_IP_15M: '1000',
      RATE_LIMIT_FACE_SIGNUP_IP_DAY: '1000',
    });
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  const redis = () => b.app.platform.redis.command;
  const todayKey = () => `safety:face:cap:${new Date().toISOString().slice(0, 10)}`;
  const sessions = async () =>
    (await b.infra.admin`SELECT count(*)::int AS n FROM safety.face_checks`)[0].n;
  /** @param {any} instance */
  const gauge = async (instance = b.app) => {
    const metric = instance.platform.metrics.registry.getSingleMetric('vouch_face_cap_reached');
    return metric ? (await metric.get()).values.at(0)?.value : undefined;
  };

  /** A no-phone face sign-up with its reference photo stored. */
  async function ready() {
    const user = await b.signUpFaceNoPhone();
    const bytes = await jpegWithGps({ width: ++width, height: 800 });
    const created = await b.call('POST', '/v1/verification/reference-photo/uploads', {
      token: user.token,
      body: { photo: { contentType: 'image/jpeg', sizeBytes: bytes.length } },
    });
    expect(created.status).toBe(201);
    const put = await fetch(created.body.photo.url, {
      method: 'PUT',
      headers: created.body.photo.headers,
      body: bytes,
    });
    expect(put.status).toBe(200);
    const stored = await b.call('POST', '/v1/verification/reference-photo', {
      token: user.token,
      body: { uploadId: created.body.uploadId },
    });
    expect(stored.status).toBe(201);
    return user;
  }

  /** @param {any} user @param {(m: string, p: string, o?: any) => Promise<any>} [at] */
  const start = (user, at = b.call) =>
    at('POST', '/v1/verification/face-check', { token: user.token, body: {} });

  it('refuses the session after the cap with FACE_CHECKS_PAUSED, before AWS is called, and alerts staff', async () => {
    await redis().del(todayKey());
    const users = [];
    for (let i = 0; i < CAP + 2; i += 1) users.push(await ready());
    const before = await sessions();
    for (const user of users.slice(0, CAP)) expect((await start(user)).status).toBe(201);
    expect(await gauge()).toBe(0);
    expect(await sessions()).toBe(before + CAP);

    const capped = await start(users.at(CAP));
    expect(capped.status).toBe(503);
    expect(capped.body.error.code).toBe('FACE_CHECKS_PAUSED');
    expect(capped.body.error.message).toMatch(/tomorrow/);
    // No session was made (the provider was never asked), and the alert is raised.
    expect(await sessions()).toBe(before + CAP);
    expect(await gauge()).toBe(1);
    // A refused request does not use up the count either.
    expect(Number(await redis().get(todayKey()))).toBe(CAP);

    // The phone link is refused the same way (one shared start).
    const link = await b.call('POST', '/v1/verification/face-check/web-link', {
      token: users[CAP + 1].token,
      body: {},
    });
    expect(link.status).toBe(201);
    const token = String(link.body.url.split('token=')[1]);
    const viaLink = await b.call('POST', '/v1/verification/face-check/link/start', {
      body: { token },
    });
    expect(viaLink.status).toBe(503);
    expect(viaLink.body.error.code).toBe('FACE_CHECKS_PAUSED');
    expect(await sessions()).toBe(before + CAP);
  });

  it('Redis losing its data (a restart) does not reset the day: the count is rebuilt from Postgres', async () => {
    await redis().del(todayKey());
    const user = await ready();
    const res = await start(user);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('FACE_CHECKS_PAUSED');
    expect(Number(await redis().get(todayKey()))).toBeGreaterThanOrEqual(CAP);
  });

  it('a higher cap lets sessions start again and clears the alert', async () => {
    const roomier = await b.startInstance({
      ROLE: 'api',
      SMS_PROVIDER: 'off',
      FACE_SIGNUP_PHONE_REQUIRED: 'false',
      FACE_DAILY_CAP: '1000',
    });
    const user = await ready();
    const res = await start(user, roomier.call);
    expect(res.status).toBe(201);
    expect(await gauge(roomier.app)).toBe(0);
  });
});
