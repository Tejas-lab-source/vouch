// @ts-check
import { createApiClient, createSession } from '@vouch/api-client';
import { describe, expect, it } from 'vitest';
import {
  cameraHelpKey,
  collegeChip,
  createAuthFlow,
  errorKey,
  faceSignupDone,
  faceSignupSteps,
  isActivating,
  nextVerificationStep,
  pollInterval,
  studentLocked,
  verificationKey,
} from '../src/index.js';

const DEVICE = '0193a2b4-0000-7000-8000-000000000001';
const TICKET = 'T'.repeat(43);

/** A fake API that records each call. @param {Record<string, (body: any) => [number, unknown]>} routes */
function setup(routes, { installId = /** @type {(() => string) | null} */ (() => DEVICE) } = {}) {
  /** @type {{ path: string, body: any }[]} */
  const calls = [];
  const fetch = /** @type {any} */ (
    async (/** @type {string} */ url, /** @type {any} */ init) => {
      const path = new URL(url).pathname;
      const body = init.body ? JSON.parse(init.body) : undefined;
      calls.push({ path, body });
      const handler = new Map(Object.entries(routes)).get(`${init.method} ${path}`);
      const [status, reply] = handler ? handler(body) : [404, {}];
      return new Response(JSON.stringify(reply), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    }
  );
  const session = createSession({
    transport: 'cookie',
    baseUrl: 'http://api',
    appVersion: '1.1.0',
    fetch,
  });
  const client = createApiClient({
    baseUrl: 'http://api',
    appVersion: '1.1.0',
    fetch,
    tokens: { get: () => session.accessToken(), refresh: () => session.refresh() },
  });
  const auth = createAuthFlow({
    client,
    session,
    platform: 'web',
    appVersion: '1.1.0',
    captchaToken: async () => 'dev',
    ...(installId ? { installId } : {}),
  });
  return { auth, calls };
}

describe('phone + face sign-up flow (Phase 30)', () => {
  it('phone code → ticket (kept in state only) → face email → details with the ticket', async () => {
    const { auth, calls } = setup({
      'POST /v1/auth/signup/phone/otp': () => [200, { sent: true }],
      'POST /v1/auth/signup/phone/verify': () => [
        200,
        { signupTicket: TICKET, expiresAt: '2026-12-28T10:30:00Z', phone: '+91 ••••• •3210' },
      ],
      'POST /v1/auth/otp': () => [200, { sent: true }],
      'POST /v1/auth/verify': (body) =>
        body.signup
          ? [
              200,
              {
                tokens: { accessToken: 'a', refreshToken: null, expiresIn: 900 },
                user: { userId: 'u_x', status: 'pending_review' },
              },
            ]
          : [
              400,
              {
                error: {
                  code: 'SIGNUP_DETAILS_REQUIRED',
                  message: 'details',
                  details: { collegeName: 'Northfield' },
                },
              },
            ],
    });
    expect(await auth.requestPhoneCode('9876543210')).toEqual({
      step: 'phoneCodeSent',
      phone: '9876543210',
    });
    expect(calls.at(-1)?.body).toEqual({
      phone: '9876543210',
      turnstileToken: 'dev',
      deviceId: DEVICE,
    });

    const ticketed = await auth.verifyPhoneCode('9876543210', '123456');
    expect(ticketed).toEqual({
      step: 'faceEmail',
      face: {
        ticket: TICKET,
        deviceId: DEVICE,
        expiresAt: '2026-12-28T10:30:00Z',
        phone: '+91 ••••• •3210',
      },
    });
    const face = /** @type {any} */ (ticketed).face;

    expect(await auth.requestCode('me@gmail.example', { face })).toMatchObject({
      step: 'codeSent',
      face,
    });
    expect(calls.at(-1)?.body).toMatchObject({ email: 'me@gmail.example', verification: 'face' });

    // A face sign-up never shows a college as verified, even if one is named.
    const details = await auth.verify({ email: 'me@gmail.example', code: '111111', face });
    expect(details).toEqual({
      step: 'needsDetails',
      email: 'me@gmail.example',
      code: '111111',
      face,
    });

    await auth.verify({
      email: 'me@gmail.example',
      code: '111111',
      face,
      signup: {
        birthDate: '2004-01-01',
        collegeId: '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e70',
        gradYear: 2027,
        biometricConsent: true,
        consent: { noticeVersion: '2026-12-draft-5', purposes: ['matching'] },
      },
    });
    expect(calls.at(-1)?.body).toMatchObject({
      verification: 'face',
      signup: {
        signupTicket: TICKET,
        signupDeviceId: DEVICE,
        biometricConsent: true,
        gradYear: 2027,
      },
    });
  });

  it('the college-email route is unchanged: no verification field, no ticket', async () => {
    const { auth, calls } = setup({ 'POST /v1/auth/otp': () => [200, { sent: true }] });
    expect(await auth.requestCode('a@northfield.edu')).toEqual({
      step: 'codeSent',
      email: 'a@northfield.edu',
    });
    expect(calls.at(-1)?.body).toEqual({ email: 'a@northfield.edu', turnstileToken: 'dev' });
  });

  it('refuses to start without an installation id (the ticket is bound to it)', async () => {
    const { auth, calls } = setup({}, { installId: null });
    await expect(auth.requestPhoneCode('9876543210')).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    expect(calls).toEqual([]);
  });

  it('maps the new errors to neutral messages', async () => {
    const { auth } = setup({
      'POST /v1/auth/signup/phone/verify': () => [
        409,
        { error: { code: 'PHONE_IN_USE', message: 'x' } },
      ],
    });
    const error = await auth.verifyPhoneCode('9876543210', '123456').catch((e) => e);
    expect(errorKey(error)).toBe('auth.face.phoneInUse');
  });
});

describe('face accounts on screen (Phase 30)', () => {
  const base = { phoneVerified: true, referencePhoto: true, faceCheck: 'none', idCard: 'none' };

  it('a face sign-up stops after the live check: active → done, held → waiting', () => {
    expect(nextVerificationStep({ ...base, accountCheck: 'none' })).toBe('face');
    expect(nextVerificationStep({ ...base, faceCheck: 'passed', accountCheck: 'none' })).toBe(
      'waiting',
    );
    expect(nextVerificationStep({ ...base, faceCheck: 'passed', accountCheck: 'checking' })).toBe(
      'waiting',
    );
    expect(nextVerificationStep({ ...base, faceCheck: 'passed', accountCheck: 'passed' })).toBe(
      'done',
    );
    // Never asks a face sign-up for its ID on the way in.
    expect(nextVerificationStep({ ...base, faceCheck: 'passed', accountCheck: 'passed' })).not.toBe(
      'id',
    );
  });

  it('upgrading to a student ID: a fresh live check, then the ID, then waiting', () => {
    const active = { ...base, accountCheck: /** @type {const} */ ('passed') };
    expect(nextVerificationStep(active, { upgrade: true })).toBe('face');
    expect(nextVerificationStep({ ...active, faceCheck: 'passed' }, { upgrade: true })).toBe('id');
    expect(
      nextVerificationStep(
        { ...active, faceCheck: 'passed', idCard: 'pending' },
        { upgrade: true },
      ),
    ).toBe('waiting');
    expect(nextVerificationStep({ ...active, idCard: 'rejected' }, { upgrade: true })).toBe(
      'rejected',
    );
  });

  it('cards: "Face verified" and no college chip; others unchanged', () => {
    const face = { collegeName: 'Face verified', verification: /** @type {const} */ ('face') };
    expect(verificationKey(face)).toBe('card.verified.face');
    expect(collegeChip(face)).toBeNull();
    expect(verificationKey({ verification: 'college' })).toBe('card.verified.college');
    expect(
      collegeChip({ collegeName: 'Northfield Institute', collegeShortName: 'Northfield' }),
    ).toBe('Northfield');
    expect(verificationKey({ verification: 'id' })).toBe('card.verified.id');
  });

  it('the student lock shows only when the server says so', () => {
    expect(studentLocked({ studentVerified: false })).toBe(true);
    expect(studentLocked({ studentVerified: true })).toBe(false);
    expect(studentLocked(undefined)).toBe(false);
  });
});

describe('camera help (Phase 30)', () => {
  it('names denied, missing, busy and poor-light cameras, and nothing else', () => {
    expect(cameraHelpKey({ name: 'NotAllowedError' })).toBe('face.camera.denied');
    expect(cameraHelpKey({ state: 'CAMERA_ACCESS_ERROR' })).toBe('face.camera.denied');
    expect(cameraHelpKey({ name: 'NotFoundError' })).toBe('face.camera.none');
    expect(cameraHelpKey({ name: 'NotReadableError' })).toBe('face.camera.busy');
    expect(cameraHelpKey({ state: 'CAMERA_FRAMERATE_ERROR' })).toBe('face.camera.light');
    expect(cameraHelpKey({ state: 'FACE_DISTANCE_ERROR' })).toBe('face.camera.light');
    // Phase 32 (ADR 0145): AWS failing now has its own message instead of the generic one.
    expect(cameraHelpKey({ state: 'SERVER_ERROR' })).toBe('face.error.service');
    expect(cameraHelpKey(new Error('boom'))).toBeNull();
    expect(cameraHelpKey(null)).toBeNull();
  });
});

describe('face sign-up: entering the app after the live check', () => {
  const base = { phoneVerified: true, referencePhoto: true, idCard: 'none' };
  it('polls only while the account is being activated', () => {
    expect(isActivating({ ...base, faceCheck: 'passed', accountCheck: 'none' })).toBe(true);
    expect(isActivating({ ...base, faceCheck: 'passed', accountCheck: 'passed' })).toBe(false);
    expect(isActivating({ ...base, faceCheck: 'passed', accountCheck: 'checking' })).toBe(false);
    expect(isActivating({ ...base, faceCheck: 'passed' })).toBe(false);
    expect(isActivating(undefined)).toBe(false);
  });
  it('enters the app once active, never while waiting for review or a student ID, never when upgrading', () => {
    expect(faceSignupDone({ ...base, faceCheck: 'passed', accountCheck: 'passed' })).toBe(true);
    expect(faceSignupDone({ ...base, faceCheck: 'passed', accountCheck: 'checking' })).toBe(false);
    expect(
      faceSignupDone({ ...base, faceCheck: 'passed', accountCheck: 'passed', idCard: 'pending' }),
    ).toBe(false);
    expect(
      faceSignupDone({ ...base, faceCheck: 'passed', accountCheck: 'passed' }, { upgrade: true }),
    ).toBe(false);
    // The college and student-ID routes have no accountCheck: they never take this exit.
    expect(faceSignupDone({ ...base, faceCheck: 'passed', idCard: 'approved' })).toBe(false);
  });
  it('polls quickly while activating, slowly while checking, and not otherwise', () => {
    expect(pollInterval({ ...base, faceCheck: 'passed', accountCheck: 'none' })).toBe(2000);
    expect(pollInterval({ ...base, faceCheck: 'passed', accountCheck: 'checking' })).toBe(30_000);
    expect(pollInterval({ ...base, faceCheck: 'passed', accountCheck: 'passed' })).toBe(false);
    expect(pollInterval({ ...base, faceCheck: 'none' })).toBe(false);
    expect(pollInterval(undefined)).toBe(false);
  });
});

describe('face sign-up without the phone step (Phase 31, ADR 0144)', () => {
  /** @returns {[number, unknown]} */
  const signedUp = () => [
    200,
    {
      tokens: { accessToken: 'a', refreshToken: null, expiresIn: 900 },
      user: { userId: 'u_x', status: 'pending_review' },
    },
  ];

  it('starts at the email with no ticket, sends the device id and never calls the phone endpoints', async () => {
    const { auth, calls } = setup({
      'POST /v1/auth/otp': () => [200, { sent: true }],
      'POST /v1/auth/verify': signedUp,
    });
    const started = await auth.startFaceWithoutPhone();
    expect(started).toEqual({
      step: 'faceEmail',
      face: { ticket: null, deviceId: DEVICE, expiresAt: null, phone: null },
    });
    const face = /** @type {any} */ (started).face;
    await auth.requestCode('me@gmail.example', { face });
    expect(calls.at(-1)?.body).toEqual({
      email: 'me@gmail.example',
      turnstileToken: 'dev',
      verification: 'face',
      deviceId: DEVICE,
    });
    await auth.verify({
      email: 'me@gmail.example',
      code: '111111',
      face,
      signup: {
        birthDate: '2004-01-01',
        collegeId: '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e70',
        biometricConsent: true,
        consent: { noticeVersion: '2026-12-draft-5', purposes: ['matching'] },
      },
    });
    const body = calls.at(-1)?.body;
    expect(body.signup.signupDeviceId).toBe(DEVICE);
    expect(body.signup).not.toHaveProperty('signupTicket');
    expect(calls.some((c) => c.path.startsWith('/v1/auth/signup/phone'))).toBe(false);
  });

  it('refuses to start without an installation id (the device limit needs it)', async () => {
    const { auth } = setup({}, { installId: null });
    await expect(auth.startFaceWithoutPhone()).rejects.toBeTruthy();
  });

  it('a face account never gets the phone step, with or without a verified phone', () => {
    const noPhone = {
      phoneVerified: false,
      referencePhoto: false,
      faceCheck: /** @type {const} */ ('none'),
      idCard: /** @type {const} */ ('none'),
      accountCheck: /** @type {const} */ ('none'),
    };
    expect(nextVerificationStep(noPhone)).toBe('reference');
    expect(nextVerificationStep({ ...noPhone, referencePhoto: true })).toBe('face');
    // The college-email ID path (no accountCheck) still asks for the phone, as before.
    const { accountCheck: _drop, ...idPath } = noPhone;
    expect(nextVerificationStep(idPath)).toBe('phone');
  });

  it('counts 4 steps without a phone and 5 with one', () => {
    expect(faceSignupSteps(/** @type {any} */ ({ phoneVerified: false }))).toEqual([
      'email',
      'details',
      'reference',
      'face',
    ]);
    expect(faceSignupSteps(/** @type {any} */ ({ phoneVerified: true }))).toHaveLength(5);
  });
});

describe('face check failures and browser support (Phase 32)', () => {
  it('gives each liveness failure its own message', async () => {
    const { cameraHelpKey } = await import('../src/verification/index.js');
    const cases = /** @type {const} */ ([
      [{ state: 'CAMERA_ACCESS_ERROR' }, 'face.camera.denied'],
      [{ state: 'DEFAULT_CAMERA_NOT_FOUND_ERROR' }, 'face.camera.none'],
      [{ name: 'NotReadableError' }, 'face.camera.busy'],
      [{ state: 'CAMERA_FRAMERATE_ERROR' }, 'face.camera.light'],
      [{ state: 'MOBILE_LANDSCAPE_ERROR' }, 'face.error.landscape'],
      [{ state: 'CONNECTION_TIMEOUT' }, 'face.error.slow'],
      [{ state: 'TIMEOUT' }, 'face.error.slow'],
      [{ state: 'SERVER_ERROR' }, 'face.error.service'],
      [{ state: 'RUNTIME_ERROR' }, 'face.error.service'],
      [
        { state: 'SERVER_ERROR', error: { name: 'SessionNotFoundException' } },
        'face.error.expired',
      ],
      [{ state: 'SERVER_ERROR', error: { name: 'ExpiredTokenException' } }, 'face.error.expired'],
    ]);
    for (const [error, key] of cases) expect(cameraHelpKey(error)).toBe(key);
    expect(cameraHelpKey(new Error('boom'))).toBeNull();
    expect(cameraHelpKey(null)).toBeNull();
  });

  it('maps the personal limit and the daily cap to "try again tomorrow"', async () => {
    const { errorKey } = await import('../src/auth.js');
    const { ApiError } = await import('@vouch/api-client');
    const err = (/** @type {string} */ code) => new ApiError({ code, message: 'x', status: 429 });
    expect(errorKey(err('FACE_CHECK_LIMIT'))).toBe('face.error.limit');
    expect(errorKey(err('FACE_CHECKS_PAUSED'))).toBe('face.error.paused');
    expect(errorKey(err('TEMPORARILY_UNAVAILABLE'))).toBe('auth.face.tryLater');
  });

  it('tells an unsupported browser before a session is spent', async () => {
    const { faceCheckSupport } = await import('../src/verification/index.js');
    const good = {
      isSecureContext: true,
      navigator: { mediaDevices: { getUserMedia: () => {} } },
      WebAssembly: { instantiate: () => {} },
      WebSocket: function WebSocket() {},
    };
    expect(faceCheckSupport(good)).toBeNull();
    expect(faceCheckSupport({ ...good, isSecureContext: false })).toBe('face.unsupported');
    expect(faceCheckSupport({ ...good, navigator: {} })).toBe('face.unsupported');
    expect(faceCheckSupport({ ...good, WebAssembly: undefined })).toBe('face.unsupported');
    expect(faceCheckSupport({ ...good, WebSocket: undefined })).toBe('face.unsupported');
  });
});

describe('an unfinished face sign-up resumes at the right step (Phase 32)', () => {
  it('follows the server state, whatever device or sign-in comes next', () => {
    const base = { phoneVerified: false, idCard: 'none', accountCheck: 'none' };
    const at = (/** @type {any} */ s) =>
      nextVerificationStep(/** @type {any} */ ({ ...base, ...s }));
    expect(at({ referencePhoto: false, faceCheck: 'none' })).toBe('reference');
    expect(at({ referencePhoto: true, faceCheck: 'none' })).toBe('face');
    // A check left open by a closed page or a server restart reads as not passed: start again.
    expect(at({ referencePhoto: true, faceCheck: 'failed' })).toBe('face');
    expect(at({ referencePhoto: true, faceCheck: 'started' })).toBe('face');
    // Held for a moderator: waiting, never asked to redo anything.
    expect(at({ referencePhoto: true, faceCheck: 'passed', accountCheck: 'checking' })).toBe(
      'waiting',
    );
    expect(at({ referencePhoto: true, faceCheck: 'passed', accountCheck: 'passed' })).toBe('done');
  });
});
