// @ts-check
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { jpegWithGps } from '../media/images.js';
import { COLLEGE_ID, SIGNUP, startBackend, WAIT_MS, FACE_NOTICE } from '../phase10/harness.js';

/**
 * Phase 31 (ADR 0144): face sign-up without the phone step (FACE_SIGNUP_PHONE_REQUIRED=false),
 * on the real stack. SMS is off on the main instance, as on the free plan. Two more instances
 * on the same database, Redis and storage stand for the setting switched back on (with SMS, and
 * with SMS still off), so a setting changed mid-sign-up is tested as a deploy would change it.
 * Every other protection stays: Turnstile, limits, liveness, the 95% match, duplicate and
 * banned faces, age review, manual review, student-ID locks and the "Face verified" badge.
 */
describe('face sign-up without a phone (Phase 31)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** The phone step required, SMS on (Phase 30 as today). @type {any} */
  let phone;
  /** The phone step required while SMS is off: refused. @type {any} */
  let smsOff;
  /** @type {string} */
  let moderator;
  /** @type {string} */
  let adminToken;
  let width = 700;
  let n = 0;

  const LIMITS = {
    APP_MIN_SUPPORTED_VERSION: '1.1.0',
    RATE_LIMIT_SIGNUP_PHONE_IP_HOUR: '1000',
    RATE_LIMIT_OTP_IP_HOUR: '1000',
    RATE_LIMIT_VERIFY_IP_15M: '1000',
    RATE_LIMIT_FACE_SIGNUP_IP_DAY: '1000',
  };

  beforeAll(async () => {
    b = await startBackend({
      ...FACE_NOTICE,
      ...LIMITS,
      SMS_PROVIDER: 'off',
      FACE_SIGNUP_PHONE_REQUIRED: 'false',
    });
    phone = await b.startInstance({
      ROLE: 'api',
      SMS_PROVIDER: 'dev',
      FACE_SIGNUP_PHONE_REQUIRED: 'true',
    });
    smsOff = await b.startInstance({
      ROLE: 'api',
      SMS_PROVIDER: 'off',
      FACE_SIGNUP_PHONE_REQUIRED: 'true',
    });
    moderator = await (await b.createStaff('moderator')).login();
    adminToken = await (await b.createStaff('admin')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  const email = () => `noph-${++n}-${randomUUID().slice(0, 6)}@gmail.example`;
  const mobile = () => `8${String(++n).padStart(3, '0')}${String(Date.now()).slice(-6)}`;
  const lastMail = (/** @type {string} */ e) => b.mail.filter((m) => m.to === e).at(-1)?.code;
  const lastSms = (/** @type {string} */ p) => b.sms.filter((m) => m.to.endsWith(p)).at(-1)?.code;
  const codeOf = (/** @type {any} */ res) => res.body?.error?.code;
  const users = async () =>
    (await b.infra.admin`SELECT count(*)::int AS n FROM identity.users`)[0].n;
  const newFace = () => jpegWithGps({ width: ++width, height: 800 });
  /** A well-formed ticket that was never issued (or has expired). */
  const fakeTicket = () => randomBytes(32).toString('base64url');

  /** @param {(m: string, p: string, o?: any) => Promise<any>} at @param {string} e */
  async function emailCode(at, e, deviceId = randomUUID()) {
    const otp = await at('POST', '/v1/auth/otp', {
      body: { email: e, turnstileToken: 'dev', verification: 'face', deviceId },
    });
    expect(otp.status).toBe(200);
    return lastMail(e);
  }

  /**
   * @param {(m: string, p: string, o?: any) => Promise<any>} at
   * @param {{ email: string, code: string | undefined, deviceId?: string, ticket?: string, signup?: object }} o
   */
  const verify = (at, o) =>
    at('POST', '/v1/auth/verify', {
      body: {
        email: o.email,
        code: o.code,
        device: { platform: 'ios' },
        verification: 'face',
        signup: {
          ...SIGNUP,
          collegeId: COLLEGE_ID,
          biometricConsent: true,
          ...(o.deviceId === undefined ? {} : { signupDeviceId: o.deviceId }),
          ...(o.ticket ? { signupTicket: o.ticket } : {}),
          ...o.signup,
        },
      },
    });

  /** A phone ticket from the phone-required instance. @param {string} p @param {string} deviceId */
  async function ticketFor(p, deviceId) {
    const sent = await phone.call('POST', '/v1/auth/signup/phone/otp', {
      body: { phone: p, turnstileToken: 'dev', deviceId },
    });
    expect(sent.status).toBe(200);
    const res = await phone.call('POST', '/v1/auth/signup/phone/verify', {
      body: { phone: p, code: lastSms(p), deviceId },
    });
    expect(res.status).toBe(200);
    return /** @type {string} */ (res.body.signupTicket);
  }

  /** @param {string} id */
  const accountOf = async (id) =>
    (
      await b.infra.admin`SELECT status, verification_method, phone_hmac IS NOT NULL AS phone,
        phone_verified_at FROM identity.users WHERE id = ${id}`
    )[0];

  /** Sends the image to its API target (ADR 0146). @param {string} token @param {any} target @param {Buffer} bytes */
  const put = async (token, target, bytes) => {
    const res = await b.sendImage(token, target, bytes);
    expect(res.status).toBe(200);
  };

  /** @param {any} user @param {Buffer} bytes @param {(m: string, p: string, o?: any) => Promise<any>} [at] */
  async function referencePhoto(user, bytes, at = b.call) {
    const created = await at('POST', '/v1/verification/reference-photo/uploads', {
      token: user.token,
      body: { photo: { contentType: 'image/jpeg', sizeBytes: bytes.length } },
    });
    expect(created.status).toBe(201);
    await put(user.token, created.body.photo, bytes);
    const stored = await at('POST', '/v1/verification/reference-photo', {
      token: user.token,
      body: { uploadId: created.body.uploadId },
    });
    expect(stored.status).toBe(201);
  }

  /** @param {any} user @param {string} simulate @param {(m: string, p: string, o?: any) => Promise<any>} [at] */
  async function faceCheck(user, simulate, at = b.call) {
    const started = await at('POST', '/v1/verification/face-check', {
      token: user.token,
      body: {},
    });
    expect(started.status).toBe(201);
    const result = await at(
      'POST',
      `/v1/verification/face-check/${started.body.faceCheckId}/result`,
      { token: user.token, body: { simulate } },
    );
    expect(result.status).toBe(200);
    return result.body;
  }

  /** A no-phone face sign-up with its reference photo. @param {Buffer} [face] */
  async function ready(face) {
    const user = await b.signUpFaceNoPhone();
    const bytes = face ?? (await newFace());
    await referencePhoto(user, bytes);
    return { ...user, face: bytes };
  }

  /** @param {string} id */
  const activated = (id) =>
    eventually(async () => ((await accountOf(id)).status === 'active' ? true : null), WAIT_MS);

  /** @param {string} publicId */
  async function reviewOf(publicId) {
    const queue = await b.call('GET', '/v1/admin/verification-reviews?limit=50', {
      token: moderator,
    });
    return queue.body.items.find((/** @type {any} */ r) => r.userId === publicId) ?? null;
  }

  it('tells the apps the phone step is off, and opens face sign-up with SMS off', async () => {
    const config = await b.call('GET', '/v1/config');
    expect(config.body.flags['auth.face_signup.v1']).toBe(true);
    expect(config.body.faceSignup).toEqual({ phoneRequired: false });
    // ID_CARD_FALLBACK stays off while face sign-up is offered (Phase 30, decision 4).
    expect(config.body.flags['auth.id_card']).toBe(false);
    const status = await b.call('GET', '/v1/admin/face-signup', { token: adminToken });
    expect(status.body).toMatchObject({ available: true, phoneRequired: false, blocks: [] });
  });

  it('creates a pending_review face account with no phone, the biometric consent and no SMS', async () => {
    const before = b.sms.length;
    const user = await b.signUpFaceNoPhone();
    expect(user.status).toBe('pending_review');
    expect(await accountOf(user.id)).toEqual({
      status: 'pending_review',
      verification_method: 'face',
      phone: false,
      phone_verified_at: null,
    });
    const [consent] = await b.infra.admin`
      SELECT purposes FROM identity.consents WHERE user_id = ${user.id}`;
    expect(consent.purposes).toContain('biometric');
    // Held for the face check, as with a phone.
    expect((await b.call('GET', '/v1/deck', { token: user.token })).status).toBe(403);
    // The verify screen starts at the photo: the phone step is not asked for.
    const mine = await b.call('GET', '/v1/verification/status', { token: user.token });
    expect(mine.body).toMatchObject({ phoneVerified: false, referencePhoto: false });
    expect(b.sms.length).toBe(before);
  });

  it('refuses the phone sign-up endpoints and never sends an SMS', async () => {
    const before = b.sms.length;
    const p = mobile();
    const deviceId = randomUUID();
    const sent = await b.call('POST', '/v1/auth/signup/phone/otp', {
      body: { phone: p, turnstileToken: 'dev', deviceId },
    });
    expect(codeOf(sent)).toBe('FEATURE_DISABLED');
    const checked = await b.call('POST', '/v1/auth/signup/phone/verify', {
      body: { phone: p, code: '123456', deviceId },
    });
    expect(codeOf(checked)).toBe('FEATURE_DISABLED');
    expect(b.sms.length).toBe(before);
  });

  it('keeps the sign-up checks: device id, biometric consent, 18+ and the college', async () => {
    const e = email();
    const code = await emailCode(b.call, e);
    const deviceId = randomUUID();
    expect(codeOf(await verify(b.call, { email: e, code }))).toBe('VALIDATION_FAILED');
    expect(
      codeOf(
        await verify(b.call, { email: e, code, deviceId, signup: { biometricConsent: undefined } }),
      ),
    ).toBe('VALIDATION_FAILED');
    expect(
      codeOf(
        await verify(b.call, { email: e, code, deviceId, signup: { birthDate: '2015-01-01' } }),
      ),
    ).toBe('UNDERAGE');
    expect(
      codeOf(
        await verify(b.call, { email: e, code, deviceId, signup: { collegeId: randomUUID() } }),
      ),
    ).toBe('VALIDATION_FAILED');
    // None of those used up the code or made an account.
    const done = await verify(b.call, { email: e, code, deviceId });
    expect(done.status).toBe(200);
    expect(done.body.user.status).toBe('pending_review');
  });

  it('limits face sign-ups without a phone to 3 a device a day (fails closed)', async () => {
    const deviceId = randomUUID();
    for (let i = 0; i < 3; i += 1) await b.signUpFaceNoPhone({ deviceId });
    const e = email();
    const code = await emailCode(b.call, e, deviceId);
    const count = await users();
    const fourth = await verify(b.call, { email: e, code, deviceId });
    expect(codeOf(fourth)).toBe('RATE_LIMITED');
    expect(await users()).toBe(count);
    // Another device is not affected.
    expect((await verify(b.call, { email: e, code, deviceId: randomUUID() })).status).toBe(200);
  });

  it('a live check that matches activates the account, with the "Face verified" badge rules', async () => {
    const user = await ready();
    expect(await faceCheck(user, 'pass')).toMatchObject({ status: 'passed' });
    await activated(user.id);
    expect(await accountOf(user.id)).toMatchObject({
      status: 'active',
      verification_method: 'face',
      phone: false,
    });
    const events = await b.infra.admin`SELECT name FROM platform.outbox
      WHERE payload->>'userId' = ${user.id} AND name LIKE 'verification.%'`;
    expect(events.map((/** @type {any} */ e) => e.name)).toEqual(['verification.face_passed.v1']);
  });

  it('a spoof or another face fails and never activates', async () => {
    const user = await ready();
    expect(await faceCheck(user, 'spoof')).toEqual({ status: 'failed', attemptsLeftToday: 2 });
    expect(await faceCheck(user, 'other_face')).toEqual({ status: 'failed', attemptsLeftToday: 1 });
    expect((await accountOf(user.id)).status).toBe('pending_review');
  });

  it('a duplicate face is held for a person, who sees "Phone not verified"', async () => {
    const first = await ready();
    await faceCheck(first, 'pass');
    await activated(first.id);
    const twin = await ready(first.face);
    expect(await faceCheck(twin, 'pass')).toMatchObject({ status: 'passed' });
    expect((await accountOf(twin.id)).status).toBe('pending_review');
    const review = await reviewOf(twin.publicId);
    expect(review).toMatchObject({
      path: 'face',
      reviewReason: 'duplicate',
      phoneVerified: false,
      possibleDuplicates: [{ userId: first.publicId, banned: false }],
    });
    // The staff panel shows the plain words, and the user view says so too.
    const panels = await b.call('GET', '/v1/admin/panels', { token: moderator });
    const panel = panels.body.items.find(
      (/** @type {any} */ p) => p.id === 'safety.verification-reviews',
    );
    const column = panel.list.columns.find((/** @type {any} */ c) => c.field === 'phoneVerified');
    expect(column.plainWhen).toContainEqual({
      field: 'phoneVerified',
      equals: 'false',
      text: 'Phone not verified',
    });
    const looked = await b.call('GET', `/v1/admin/users/${twin.publicId}`, { token: moderator });
    expect(looked.body).toMatchObject({ verificationMethod: 'face', phoneVerified: false });
  });

  it('a banned face without a phone is held as banned_face and needs the written override', async () => {
    const banned = await ready();
    await faceCheck(banned, 'pass');
    await activated(banned.id);
    const ban = await b.call('POST', '/v1/admin/bans', {
      token: adminToken,
      body: { userId: banned.publicId, reason: 'Harassment after warnings.' },
    });
    expect(ban.status).toBe(201);
    const again = await ready(banned.face);
    expect((await faceCheck(again, 'pass')).status).toBe('passed');
    const review = await reviewOf(again.publicId);
    expect(review).toMatchObject({ reviewReason: 'banned_face', possibleBanEvasion: true });
    const plain = await b.call(
      'POST',
      `/v1/admin/verification-reviews/${review.reviewId}/decision`,
      { token: moderator, body: { decision: 'approve' } },
    );
    expect(codeOf(plain)).toBe('BAN_EVASION_OVERRIDE_REQUIRED');
    expect((await accountOf(again.id)).status).toBe('pending_review');
    // The banned email cannot sign up again either.
    const code = await emailCode(b.call, banned.email);
    expect(
      codeOf(await verify(b.call, { email: banned.email, code, deviceId: randomUUID() })),
    ).toBe('ACCOUNT_BANNED');
  });

  it('an estimated minor is held for age review', async () => {
    const user = await ready();
    expect((await faceCheck(user, 'minor')).status).toBe('passed');
    expect(await reviewOf(user.publicId)).toMatchObject({
      path: 'face',
      reviewReason: 'under_age',
    });
  });

  it('a face account without a phone stays locked out of student-only parts until its ID is checked', async () => {
    const user = await ready();
    await faceCheck(user, 'pass');
    await activated(user.id);
    const refreshed = await b.call('POST', '/v1/auth/refresh', {
      body: { refreshToken: user.refreshToken },
    });
    const token = refreshed.body.tokens.accessToken;
    const me = await b.call('GET', '/v1/me', { token });
    expect(me.body.studentVerified ?? false).toBe(false);
  });

  describe('with the phone step required', () => {
    it('SMS off: face sign-up is refused, and so is the phone step', async () => {
      const config = await smsOff.call('GET', '/v1/config');
      expect(config.body.flags['auth.face_signup.v1']).toBe(false);
      expect(config.body.faceSignup).toEqual({ phoneRequired: true });
      const status = await smsOff.call('GET', '/v1/admin/face-signup', { token: adminToken });
      expect(status.body).toMatchObject({
        available: false,
        phoneRequired: true,
        blocks: ['sms_off'],
      });
      const sent = await smsOff.call('POST', '/v1/auth/signup/phone/otp', {
        body: { phone: mobile(), turnstileToken: 'dev', deviceId: randomUUID() },
      });
      expect(codeOf(sent)).toBe('FEATURE_DISABLED');
      // A new address gets no code (the answer is still "sent"), and a sign-up is refused.
      const e = email();
      const before = b.mail.length;
      await emailCode(smsOff.call, e);
      expect(b.mail.length).toBe(before);
      // A code sent while sign-up was open (another instance) cannot make an account here.
      const deviceId = randomUUID();
      const code = await emailCode(b.call, e, deviceId);
      const count = await users();
      expect(codeOf(await verify(smsOff.call, { email: e, code, deviceId }))).toBe(
        'FEATURE_DISABLED',
      );
      expect(await users()).toBe(count);
    });

    it('a client cannot skip the phone: no ticket, no account, and the email code still works', async () => {
      const e = email();
      const deviceId = randomUUID();
      const code = await emailCode(phone.call, e, deviceId);
      const count = await users();
      const skipped = await verify(phone.call, { email: e, code, deviceId });
      expect(codeOf(skipped)).toBe('SIGNUP_TICKET_INVALID');
      // Not even with an invented ticket.
      const forged = await verify(phone.call, { email: e, code, deviceId, ticket: fakeTicket() });
      expect(codeOf(forged)).toBe('SIGNUP_TICKET_INVALID');
      expect(await users()).toBe(count);
      const ticket = await ticketFor(mobile(), deviceId);
      const done = await verify(phone.call, { email: e, code, deviceId, ticket });
      expect(done.status).toBe(200);
      const [row] = await b.infra.admin`SELECT id FROM identity.users
        WHERE public_id = ${done.body.user.userId}`;
      expect(await accountOf(row.id)).toMatchObject({ verification_method: 'face', phone: true });
    });

    it('Phase 30 as today: phone → ticket → email → account with the verified phone', async () => {
      const p = mobile();
      const deviceId = randomUUID();
      const ticket = await ticketFor(p, deviceId);
      const e = email();
      const code = await emailCode(phone.call, e, deviceId);
      const done = await verify(phone.call, { email: e, code, deviceId, ticket });
      expect(done.status).toBe(200);
      const [row] = await b.infra.admin`SELECT id FROM identity.users
        WHERE public_id = ${done.body.user.userId}`;
      const account = await accountOf(row.id);
      expect(account).toMatchObject({ verification_method: 'face', phone: true });
      expect(account.phone_verified_at).not.toBeNull();
    });
  });

  describe('the setting changed mid-sign-up', () => {
    it('turned off after the phone step: the ticket still brings its verified number', async () => {
      const deviceId = randomUUID();
      const ticket = await ticketFor(mobile(), deviceId);
      const e = email();
      const code = await emailCode(b.call, e, deviceId);
      const done = await verify(b.call, { email: e, code, deviceId, ticket });
      expect(done.status).toBe(200);
      const [row] = await b.infra.admin`SELECT id FROM identity.users
        WHERE public_id = ${done.body.user.userId}`;
      expect(await accountOf(row.id)).toMatchObject({ phone: true });
    });

    it('turned off with an expired ticket: carries on without a phone', async () => {
      const e = email();
      const deviceId = randomUUID();
      const code = await emailCode(b.call, e, deviceId);
      const done = await verify(b.call, { email: e, code, deviceId, ticket: fakeTicket() });
      expect(done.status).toBe(200);
    });

    it('turned on before the account is made: asks for the phone, keeping the email code', async () => {
      const e = email();
      const deviceId = randomUUID();
      const code = await emailCode(b.call, e, deviceId);
      expect(codeOf(await verify(phone.call, { email: e, code, deviceId }))).toBe(
        'SIGNUP_TICKET_INVALID',
      );
      const ticket = await ticketFor(mobile(), deviceId);
      expect((await verify(phone.call, { email: e, code, deviceId, ticket })).status).toBe(200);
    });

    it('turned on after the account is made: nobody is stuck or locked out', async () => {
      const user = await b.signUpFaceNoPhone();
      // The photo and the live check go on through the phone-required instance.
      await referencePhoto(user, await newFace(), phone.call);
      expect(await faceCheck(user, 'pass', phone.call)).toMatchObject({ status: 'passed' });
      await activated(user.id);
      // Signing in again works there too (an existing account never needs a phone).
      const code = await emailCode(phone.call, user.email);
      const signedIn = await phone.call('POST', '/v1/auth/verify', {
        body: { email: user.email, code, device: { platform: 'ios' }, verification: 'face' },
      });
      expect(signedIn.status).toBe(200);
      expect(signedIn.body.user).toMatchObject({ userId: user.publicId, status: 'active' });
      // The web fallback link of a face account needs no phone either.
      const link = await phone.call('POST', '/v1/verification/face-check/web-link', {
        token: signedIn.body.tokens.accessToken,
        body: {},
      });
      expect(codeOf(link)).not.toBe('VERIFICATION_STEP_MISSING');
    });
  });

  it('leaves the college-email route unchanged (no SMS, active at once)', async () => {
    const before = b.sms.length;
    const user = await b.signUp();
    expect(user.status).toBe('active');
    const [row] = await b.infra.admin`SELECT verification_method, phone_hmac
      FROM identity.users WHERE id = ${user.id}`;
    expect(row).toEqual({ verification_method: 'college_email', phone_hmac: null });
    expect(b.sms.length).toBe(before);
  });
});
