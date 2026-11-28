// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';

/**
 * Phase 15A, Stage 1 (ADR 0031): one sign-in at a time. A new sign-in ends the old one on
 * every route and socket within a second, and the old device is told why.
 */
describe('single login (Phase 15A)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;

  beforeAll(async () => {
    b = await startBackend();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** Signs in again with the same email on another device. @param {string} email */
  async function signInAgain(email, platform = 'web') {
    await b.call('POST', '/v1/auth/otp', { body: { email, turnstileToken: 'dev' } });
    const code = b.mail.filter((m) => m.to === email.toLowerCase()).at(-1)?.code;
    const res = await b.call('POST', '/v1/auth/verify', {
      body: {
        email,
        code,
        device: { platform, installId: '0193a000-0000-7000-8000-0000000000bb' },
      },
    });
    expect(res.status).toBe(200);
    return res.body.tokens;
  }

  it('signing in on a second device kicks the first device’s socket within a second', async () => {
    const user = await b.signUp();
    const old = await b.socket(user.token);
    /** @type {any[]} */
    const revoked = [];
    old.on('auth.revoked', (payload) => revoked.push(payload));
    const disconnected = new Promise((resolve) => old.once('disconnect', resolve));

    const started = Date.now();
    const fresh = await signInAgain(user.email);
    await disconnected;
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(revoked).toEqual([{ reason: 'signed_in_elsewhere' }]);

    // Every route refuses the old access token at once; the new one works.
    const oldCall = await b.call('GET', '/v1/me/profile', { token: user.token });
    expect([oldCall.status, oldCall.body.error.code]).toEqual([401, 'SIGNED_IN_ELSEWHERE']);
    expect(oldCall.body.error.message).toMatch(/used on another device/);
    expect((await b.call('GET', '/v1/me/devices', { token: fresh.accessToken })).status).toBe(200);

    // The old token cannot reconnect a socket either.
    await expect(b.socket(user.token)).rejects.toBeTruthy();
    const ok = await b.socket(fresh.accessToken);
    expect(ok.connected).toBe(true);
    ok.close();
  });

  it('a new-device sign-in emits user.signed_in.v1 without email or IP, and pushes a notice', async () => {
    const user = await b.signUp();
    const pushToken = `ExponentPushToken[signin-${user.id.slice(-6)}]`;
    expect((await b.registerPush(user.token, pushToken)).status).toBe(200);
    await signInAgain(user.email);
    await eventually(
      () =>
        b.pushes.some((p) => p.token === pushToken && p.data.type === 'security.new_sign_in') ||
        null,
      20_000,
    );
    const notice = /** @type {any} */ (
      b.pushes.find((p) => p.data.type === 'security.new_sign_in')
    );
    expect(notice.title).toBe('New sign-in');
    expect(JSON.stringify(notice)).not.toMatch(/web|ios|android/);
    const rows = await b.infra.admin`SELECT payload FROM platform.outbox
      WHERE name = 'user.signed_in.v1' AND payload->>'userId' = ${user.id}
      ORDER BY id`;
    expect(rows).toHaveLength(2);
    const last = rows.at(-1)?.payload;
    expect(last).toMatchObject({ newDevice: true, revokedSessions: 1, platform: 'web' });
    expect(JSON.stringify(last)).not.toMatch(/@|\d+\.\d+\.\d+\.\d+/);
  });
});
