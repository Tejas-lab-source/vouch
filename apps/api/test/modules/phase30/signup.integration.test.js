// @ts-check
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import {
  COLLEGE_ID,
  DOMAIN,
  SIGNUP,
  startBackend,
  WAIT_MS,
  FACE_NOTICE,
} from '../phase10/harness.js';

/**
 * Phase 30, Stage 2 (ADR 0138): the phone-first face sign-up on the real stack: phone → SMS
 * code → ticket → any email → code → details → a `pending_review` account with method `face`
 * and the verified phone. Enumeration, tickets (reuse, expiry, theft), races, limits, and the
 * college-email route unchanged.
 */
describe('face sign-up, phone first (Phase 30)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {string} */
  let adminToken;
  /** @type {import('ioredis').Redis} */
  let redis;
  let n = 0;

  beforeAll(async () => {
    b = await startBackend({
      ...FACE_NOTICE,
      APP_MIN_SUPPORTED_VERSION: '1.1.0',
      // Every request here comes from one test IP; the per-device limit keeps its default (5).
      RATE_LIMIT_SIGNUP_PHONE_IP_HOUR: '1000',
      RATE_LIMIT_OTP_IP_HOUR: '1000',
      RATE_LIMIT_VERIFY_IP_15M: '1000',
    });
    adminToken = await (await b.createStaff('admin')).login();
    redis = new Redis(b.infra.redisUrl);
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    redis?.disconnect();
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  const phone = () => `9${String(++n).padStart(3, '0')}${String(Date.now()).slice(-6)}`;
  const email = () => `face-${++n}-${randomUUID().slice(0, 6)}@gmail.example`;
  const lastSms = (/** @type {string} */ p) => b.sms.filter((m) => m.to.endsWith(p)).at(-1);
  const lastMail = (/** @type {string} */ e) => b.mail.filter((m) => m.to === e).at(-1)?.code;

  /** @param {string} p @param {string} deviceId */
  async function ticketFor(p, deviceId) {
    const sent = await b.call('POST', '/v1/auth/signup/phone/otp', {
      body: { phone: p, turnstileToken: 'dev', deviceId },
    });
    expect(sent.status).toBe(200);
    const res = await b.call('POST', '/v1/auth/signup/phone/verify', {
      body: { phone: p, code: lastSms(p)?.code, deviceId },
    });
    return res;
  }

  /** @param {string} e */
  async function emailCode(e) {
    const otp = await b.call('POST', '/v1/auth/otp', {
      body: { email: e, turnstileToken: 'dev', verification: 'face' },
    });
    expect(otp.status).toBe(200);
    return lastMail(e);
  }

  /** @param {{ email: string, code: string | undefined, ticket: string, deviceId: string, signup?: object }} o */
  const verify = (o) =>
    b.call('POST', '/v1/auth/verify', {
      body: {
        email: o.email,
        code: o.code,
        device: { platform: 'ios' },
        verification: 'face',
        signup: {
          ...SIGNUP,
          collegeId: COLLEGE_ID,
          biometricConsent: true,
          signupTicket: o.ticket,
          signupDeviceId: o.deviceId,
          ...o.signup,
        },
      },
    });

  it('creates a pending_review face account with the verified phone and biometric consent', async () => {
    const user = await b.signUpFace();
    expect(user.status).toBe('pending_review');
    const [row] = await b.infra.admin`
      SELECT verification_method, status, phone_hmac IS NOT NULL AS phone, phone_verified_at, college_id
      FROM identity.users WHERE id = ${user.id}`;
    expect(row).toMatchObject({
      verification_method: 'face',
      status: 'pending_review',
      phone: true,
    });
    expect(row.phone_verified_at).not.toBeNull();
    const [consent] = await b.infra.admin`
      SELECT purposes FROM identity.consents WHERE user_id = ${user.id}`;
    expect(consent.purposes).toContain('biometric');
    // The account is held for the face check: locked routes answer ACCOUNT_PENDING_REVIEW.
    const deck = await b.call('GET', '/v1/deck', { token: user.token });
    expect(deck.status).toBe(403);
    // No ticket is left behind.
    expect(await redis.keys('identity:signup:*')).toEqual([]);
  });

  it('answers "sent" and sends the same SMS for new, registered and banned numbers', async () => {
    const registered = await b.signUpFace();
    const banned = await b.signUpFace();
    const ban = await b.call('POST', '/v1/admin/bans', {
      token: adminToken,
      body: { userId: banned.publicId, reason: 'spam' },
    });
    expect(ban.status).toBe(201);
    const fresh = phone();
    for (const p of [fresh, registered.phone, banned.phone]) {
      const before = b.sms.length;
      const res = await b.call('POST', '/v1/auth/signup/phone/otp', {
        body: { phone: p, turnstileToken: 'dev', deviceId: randomUUID() },
      });
      expect(res).toEqual({ status: 200, body: { sent: true } });
      expect(b.sms.length).toBe(before + 1);
      expect(lastSms(p)?.code).toMatch(/^\d{6}$/);
    }
  });

  it('reveals PHONE_IN_USE and ACCOUNT_BANNED only after a correct code', async () => {
    const registered = await b.signUpFace();
    const device = randomUUID();
    await b.call('POST', '/v1/auth/signup/phone/otp', {
      body: { phone: registered.phone, turnstileToken: 'dev', deviceId: device },
    });
    const wrong = await b.call('POST', '/v1/auth/signup/phone/verify', {
      body: { phone: registered.phone, code: '000000', deviceId: device },
    });
    expect(wrong.body?.error?.code ?? wrong.body?.code).not.toBe('PHONE_IN_USE');
    expect(wrong.status).toBe(400);
    const right = await b.call('POST', '/v1/auth/signup/phone/verify', {
      body: { phone: registered.phone, code: lastSms(registered.phone)?.code, deviceId: device },
    });
    expect(right.status).toBe(409);
    expect(JSON.stringify(right.body)).toContain('PHONE_IN_USE');
    expect(JSON.stringify(right.body)).toMatch(/email/i);

    const banned = await b.signUpFace();
    const ban = await b.call('POST', '/v1/admin/bans', {
      token: adminToken,
      body: { userId: banned.publicId, reason: 'spam' },
    });
    expect(ban.status).toBe(201);
    // The ban reaches identity through the outbox (the banned phone is recorded by a consumer),
    // so wait for it before asking: the race made this test flaky under load.
    await eventually(async () => {
      const rows = await b.infra
        .admin`SELECT 1 FROM identity.banned_phones WHERE ban_id = ${ban.body.banId}`;
      return rows.length > 0 ? true : null;
    }, WAIT_MS);
    const res = await ticketFor(banned.phone, randomUUID());
    expect(JSON.stringify(res.body)).toContain('ACCOUNT_BANNED');
  });

  it('a code from another device does not work (codes are per number and device)', async () => {
    const p = phone();
    await b.call('POST', '/v1/auth/signup/phone/otp', {
      body: { phone: p, turnstileToken: 'dev', deviceId: randomUUID() },
    });
    const res = await b.call('POST', '/v1/auth/signup/phone/verify', {
      body: { phone: p, code: lastSms(p)?.code, deviceId: randomUUID() },
    });
    expect(JSON.stringify(res.body)).toContain('OTP_EXPIRED');
  });

  it('five wrong codes burn the phone code', async () => {
    const p = phone();
    const device = randomUUID();
    await b.call('POST', '/v1/auth/signup/phone/otp', {
      body: { phone: p, turnstileToken: 'dev', deviceId: device },
    });
    const codes = [];
    for (let i = 0; i < 5; i++) {
      const r = await b.call('POST', '/v1/auth/signup/phone/verify', {
        body: { phone: p, code: '000001', deviceId: device },
      });
      codes.push(r.body?.error?.code ?? r.body?.code);
    }
    expect(JSON.stringify(codes)).toContain('OTP_ATTEMPTS_EXHAUSTED');
    const late = await b.call('POST', '/v1/auth/signup/phone/verify', {
      body: { phone: p, code: lastSms(p)?.code, deviceId: device },
    });
    expect(JSON.stringify(late.body)).toContain('OTP_EXPIRED');
  });

  it('a ticket works once: a second sign-up with it is refused', async () => {
    const p = phone();
    const device = randomUUID();
    const t = (await ticketFor(p, device)).body.signupTicket;
    const first = email();
    const ok = await verify({
      email: first,
      code: await emailCode(first),
      ticket: t,
      deviceId: device,
    });
    expect(ok.status).toBe(200);
    const second = email();
    const again = await verify({
      email: second,
      code: await emailCode(second),
      ticket: t,
      deviceId: device,
    });
    expect(again.status).toBe(400);
    expect(JSON.stringify(again.body)).toContain('SIGNUP_TICKET_INVALID');
  });

  it('a stolen ticket used from another device, an expired or a made-up ticket is refused', async () => {
    const p = phone();
    const device = randomUUID();
    const t = (await ticketFor(p, device)).body.signupTicket;
    const e = email();
    const code = await emailCode(e);
    const stolen = await verify({ email: e, code, ticket: t, deviceId: randomUUID() });
    expect(JSON.stringify(stolen.body)).toContain('SIGNUP_TICKET_INVALID');
    const madeUp = await verify({ email: e, code, ticket: 'x'.repeat(43), deviceId: device });
    expect(JSON.stringify(madeUp.body)).toContain('SIGNUP_TICKET_INVALID');
    // Expiry: the key's TTL runs out.
    for (const key of await redis.keys('identity:signup:*')) await redis.pexpire(key, 1);
    await new Promise((r) => setTimeout(r, 20));
    const expired = await verify({ email: e, code, ticket: t, deviceId: device });
    expect(JSON.stringify(expired.body)).toContain('SIGNUP_TICKET_INVALID');
    // None of these used up the email code.
    const p2 = phone();
    const t2 = (await ticketFor(p2, device)).body.signupTicket;
    const ok = await verify({ email: e, code, ticket: t2, deviceId: device });
    expect(ok.status).toBe(200);
  });

  it('only a hash of the ticket is stored, with the number sealed', async () => {
    const p = phone();
    const res = await ticketFor(p, randomUUID());
    const keys = await redis.keys('identity:signup:*');
    const raw = await redis.get(
      /** @type {string} */ (keys.find((k) => !k.includes(':ip:') && !k.includes(':device:'))),
    );
    expect(raw).not.toContain(res.body.signupTicket);
    expect(raw).not.toContain(p);
    expect(keys.join()).not.toContain(res.body.signupTicket);
    expect(res.body.phone).toMatch(/^\+91 ••••• •\d{4}$/);
  });

  it('a failed check uses up neither the ticket nor the email code (under 18, no consent)', async () => {
    const p = phone();
    const device = randomUUID();
    const t = (await ticketFor(p, device)).body.signupTicket;
    const e = email();
    const code = await emailCode(e);
    const young = new Date();
    young.setFullYear(young.getFullYear() - 17);
    const under = await verify({
      email: e,
      code,
      ticket: t,
      deviceId: device,
      signup: { birthDate: young.toISOString().slice(0, 10) },
    });
    expect(JSON.stringify(under.body)).toContain('UNDERAGE');
    const noConsent = await verify({
      email: e,
      code,
      ticket: t,
      deviceId: device,
      signup: { biometricConsent: undefined },
    });
    expect(noConsent.status).toBe(400);
    const noYear = await verify({
      email: e,
      code,
      ticket: t,
      deviceId: device,
      signup: { gradYear: undefined },
    });
    expect(noYear.status).toBe(400);
    const ok = await verify({ email: e, code, ticket: t, deviceId: device });
    expect(ok.status).toBe(200);
    expect(ok.body.user.status).toBe('pending_review');
  });

  it('two sign-ups racing for one number: the second gets PHONE_IN_USE', async () => {
    const p = phone();
    const [d1, d2] = [randomUUID(), randomUUID()];
    const t1 = (await ticketFor(p, d1)).body.signupTicket;
    const t2 = (await ticketFor(p, d2)).body.signupTicket;
    const [e1, e2] = [email(), email()];
    const [c1, c2] = [await emailCode(e1), await emailCode(e2)];
    const results = await Promise.all([
      verify({ email: e1, code: c1, ticket: t1, deviceId: d1 }),
      verify({ email: e2, code: c2, ticket: t2, deviceId: d2 }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
    expect(JSON.stringify(results.find((r) => r.status === 409)?.body)).toContain('PHONE_IN_USE');
    const winner = /** @type {any} */ (results.find((r) => r.status === 200)).body.user.userId;
    const [{ count }] = await b.infra.admin`
      SELECT count(*)::int AS count FROM identity.users
      WHERE phone_hmac = (SELECT phone_hmac FROM identity.users WHERE public_id = ${winner})`;
    expect(count).toBe(1);
  });

  it('an existing email with a ticket signs in normally; its phone is never attached or replaced', async () => {
    const existing = await b.signUpFace();
    const [before] = await b.infra
      .admin`SELECT phone_hmac FROM identity.users WHERE id = ${existing.id}`;
    const p = phone();
    const device = randomUUID();
    const t = (await ticketFor(p, device)).body.signupTicket;
    const res = await verify({
      email: existing.email,
      code: await emailCode(existing.email),
      ticket: t,
      deviceId: device,
    });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ userId: existing.publicId, newUser: false });
    const [after] = await b.infra
      .admin`SELECT phone_hmac FROM identity.users WHERE id = ${existing.id}`;
    expect(after.phone_hmac.equals(before.phone_hmac)).toBe(true);
  });

  it('a college-domain email with a ticket follows the college-email rules (no phone attached)', async () => {
    const p = phone();
    const device = randomUUID();
    const t = (await ticketFor(p, device)).body.signupTicket;
    const e = `college-${++n}-${Date.now()}@${DOMAIN}`;
    const res = await verify({ email: e, code: await emailCode(e), ticket: t, deviceId: device });
    expect(res.status).toBe(200);
    expect(res.body.user.status).toBe('active');
    const [row] = await b.infra.admin`
      SELECT verification_method, phone_hmac FROM identity.users WHERE public_id = ${res.body.user.userId}`;
    expect(row).toMatchObject({ verification_method: 'college_email', phone_hmac: null });
  });

  it('a banned email cannot sign up with a ticket', async () => {
    const victim = await b.signUpFace();
    await b.call('POST', '/v1/admin/bans', {
      token: adminToken,
      body: { userId: victim.publicId, reason: 'spam' },
    });
    const p = phone();
    const device = randomUUID();
    const t = (await ticketFor(p, device)).body.signupTicket;
    const res = await verify({
      email: victim.email,
      code: await emailCode(victim.email),
      ticket: t,
      deviceId: device,
    });
    expect(JSON.stringify(res.body)).toContain('ACCOUNT_BANNED');
  });

  it('refuses a failed bot check and limits codes per device, failing closed', async () => {
    const bad = await b.call('POST', '/v1/auth/signup/phone/otp', {
      body: { phone: phone(), turnstileToken: 'bad-captcha', deviceId: randomUUID() },
    });
    expect(JSON.stringify(bad.body)).toContain('CAPTCHA_FAILED');
    const device = randomUUID();
    const statuses = [];
    for (let i = 0; i < 6; i++) {
      const r = await b.call('POST', '/v1/auth/signup/phone/otp', {
        body: { phone: phone(), turnstileToken: 'dev', deviceId: device },
      });
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(statuses[5]).toBe(429);
  });

  it('GET /v1/config shows face sign-up and hides the old ID-first entry; staff see why', async () => {
    const config = await b.call('GET', '/v1/config');
    expect(config.body.flags).toMatchObject({ 'auth.face_signup.v1': true, 'auth.id_card': false });
    const status = await b.call('GET', '/v1/admin/face-signup', { token: adminToken });
    // Phase 31 (ADR 0144): the status also says whether the phone step is required (default yes).
    expect(status.body).toEqual({
      available: true,
      blocks: [],
      minAppVersion: '1.1.0',
      phoneRequired: true,
    });
    expect(config.body.faceSignup).toEqual({ phoneRequired: true });
  });

  it('turned off: new sign-ups are refused, existing face accounts still sign in', async () => {
    const existing = await b.signUpFace();
    const put = await b.call('PUT', '/v1/admin/flags/auth.face_signup.v1', {
      token: adminToken,
      body: { enabled: false, rules: [] },
    });
    expect(put.status).toBe(200);
    try {
      await expect
        .poll(async () => (await b.call('GET', '/v1/config')).body.flags['auth.face_signup.v1'], {
          timeout: 40_000,
        })
        .toBe(false);
      const status = await b.call('GET', '/v1/admin/face-signup', { token: adminToken });
      expect(status.body).toMatchObject({ available: false, blocks: ['flag_off'] });
      const refused = await b.call('POST', '/v1/auth/signup/phone/otp', {
        body: { phone: phone(), turnstileToken: 'dev', deviceId: randomUUID() },
      });
      expect(JSON.stringify(refused.body)).toContain('FEATURE_DISABLED');
      // A new address gets "sent" but no email (no account exists, no enumeration).
      const stranger = email();
      const before = b.mail.length;
      const otp = await b.call('POST', '/v1/auth/otp', {
        body: { email: stranger, turnstileToken: 'dev', verification: 'face' },
      });
      expect(otp.body).toEqual({ sent: true });
      expect(b.mail.length).toBe(before);
      // The existing face account signs in.
      const signIn = await b.call('POST', '/v1/auth/verify', {
        body: {
          email: existing.email,
          code: await emailCode(existing.email),
          device: { platform: 'ios' },
          verification: 'face',
        },
      });
      expect(signIn.status).toBe(200);
      expect(signIn.body.user).toMatchObject({ userId: existing.publicId, newUser: false });
    } finally {
      await b.call('PUT', '/v1/admin/flags/auth.face_signup.v1', {
        token: adminToken,
        body: { enabled: true, rules: [] },
      });
    }
  });
});
