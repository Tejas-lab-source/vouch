// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';

/**
 * Production before MSG91 and AWS are bought: the ID-card sign-up is off (ID_CARD_FALLBACK=false),
 * the clients are told so through `auth.id_card`, and the server refuses it. A college-email
 * sign-up still works.
 */
describe('launch: ID-card sign-up off until SMS and face checks exist', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  beforeAll(async () => {
    b = await startBackend({
      ID_CARD_FALLBACK: 'false',
      SMS_PROVIDER: 'off',
      FACE_PROVIDER: 'off',
    });
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  it('tells the clients the option is off and refuses it', async () => {
    const config = await b.call('GET', '/v1/config');
    expect(config.status).toBe(200);
    expect(config.body.flags['auth.id_card']).toBe(false);

    const otp = await b.call('POST', '/v1/auth/otp', {
      body: { email: 'someone@gmail.com', turnstileToken: 'dev', verification: 'id_card' },
    });
    expect(otp.status).toBe(403);
    expect(otp.body.error.code).toBe('FEATURE_DISABLED');
  });

  it('a college-email sign-up still works', async () => {
    const user = await b.signUp();
    expect(user.token).toBeTruthy();
  });
});
