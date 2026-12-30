// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { COLLEGE_ID, startBackend, FACE_NOTICE } from '../phase10/harness.js';

/**
 * Phase 30, owner fix 2: both phone routes (the Path 2 phone step and the phone-first face
 * sign-up) share one daily SMS budget and set `vouch_sms_cap_reached` the same way: 1 when the
 * cap refuses a code, 0 after a code is sent successfully.
 */
describe('SMS daily cap alert on both phone routes (Phase 30)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  let n = 0;

  beforeAll(async () => {
    b = await startBackend({
      ...FACE_NOTICE,
      APP_MIN_SUPPORTED_VERSION: '1.1.0',
      SMS_DAILY_CAP: '1',
      RATE_LIMIT_SIGNUP_PHONE_IP_HOUR: '1000',
      RATE_LIMIT_SIGNUP_PHONE_DEVICE_HOUR: '1000',
    });
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** The gauge's value (undefined before it was ever set). */
  const gauge = async () => {
    const metric = b.app.platform.metrics.registry.getSingleMetric('vouch_sms_cap_reached');
    return metric ? (await metric.get()).values.at(0)?.value : undefined;
  };
  /** A new day: the shared daily budget starts again. */
  const newDay = () => b.app.platform.redis.command.del('platform:rl:identity:sms:all');
  const phone = () => `98${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

  /** The phone-first sign-up's code (public). */
  const signupCode = () =>
    b.call('POST', '/v1/auth/signup/phone/otp', {
      body: { phone: phone(), turnstileToken: 'dev', deviceId: randomUUID() },
    });
  /** The Path 2 phone step's code (a signed-in student-ID sign-up). */
  async function pathTwoCode() {
    const user = await b.signUp({
      email: `cap-${++n}-${Date.now()}@personal.example.com`,
      verification: 'id_card',
      collegeId: COLLEGE_ID,
    });
    return b.call('POST', '/v1/auth/phone/otp', { token: user.token, body: { phone: phone() } });
  }

  it('the phone-first sign-up sets the alert at the cap and clears it after a sent code', async () => {
    await newDay();
    expect((await signupCode()).status).toBe(200);
    expect(await gauge()).toBe(0);
    const capped = await signupCode();
    expect(capped.status).toBe(503);
    expect(capped.body.error.code).toBe('TEMPORARILY_UNAVAILABLE');
    expect(await gauge()).toBe(1);
    await newDay();
    expect((await signupCode()).status).toBe(200);
    expect(await gauge()).toBe(0);
  });

  it('the Path 2 phone step does the same, and both routes share one budget', async () => {
    await newDay();
    expect((await pathTwoCode()).status).toBe(200);
    expect(await gauge()).toBe(0);
    // The budget the Path 2 step used is the sign-up's too.
    expect((await signupCode()).status).toBe(503);
    expect(await gauge()).toBe(1);
    await newDay();
    expect((await signupCode()).status).toBe(200);
    const capped = await pathTwoCode();
    expect(capped.status).toBe(503);
    expect(await gauge()).toBe(1);
    await newDay();
    expect((await pathTwoCode()).status).toBe(200);
    expect(await gauge()).toBe(0);
  });
});
