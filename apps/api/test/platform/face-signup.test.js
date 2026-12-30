// @ts-check
import { describe, expect, it } from 'vitest';
import {
  createFaceSignupAvailability,
  facePhoneRequired,
  faceSignupDefault,
} from '../../src/platform/face-signup.js';

const READY = {
  FACE_SIGNUP_ENABLED: true,
  SMS_PROVIDER: 'msg91',
  FACE_PROVIDER: 'rekognition',
  APP_MIN_SUPPORTED_VERSION: '1.1.0',
  PRIVACY_NOTICE_VERSION: '2026-12-draft-5',
};

/** A flag store whose stored value wins over the env fallback, like `platform/flags.js`. */
const stored = (/** @type {boolean | undefined} */ value) => ({
  isEnabledOr: async (
    /** @type {string} */ key,
    /** @type {any} */ _s,
    /** @type {boolean} */ fallback,
  ) => {
    expect(key).toBe('auth.face_signup.v1');
    return value ?? fallback;
  },
});

describe('face sign-up availability (Phase 30, owner correction A1)', () => {
  it('is available only when the flag, SMS, face and the minimum app version all allow it', async () => {
    const check = createFaceSignupAvailability({ config: READY, flags: stored(undefined) });
    expect(await check({})).toEqual({ available: true, phoneRequired: true, blocks: [] });
  });

  it('refuses when a stored flag is on but a provider is off', async () => {
    for (const [config, block] of /** @type {const} */ ([
      [{ ...READY, SMS_PROVIDER: 'off' }, 'sms_off'],
      [{ ...READY, FACE_PROVIDER: 'off' }, 'face_off'],
    ])) {
      const check = createFaceSignupAvailability({ config, flags: stored(true) });
      expect(await check({})).toEqual({ available: false, phoneRequired: true, blocks: [block] });
    }
  });

  it('refuses when a stored flag is on but old apps are still allowed', async () => {
    for (const version of ['0.0.0', '1.0.9', '1.0.0']) {
      const check = createFaceSignupAvailability({
        config: { ...READY, APP_MIN_SUPPORTED_VERSION: version },
        flags: stored(true),
      });
      expect(await check({})).toEqual({
        available: false,
        phoneRequired: true,
        blocks: ['app_version'],
      });
    }
    const newer = createFaceSignupAvailability({
      config: { ...READY, APP_MIN_SUPPORTED_VERSION: '1.10.0' },
      flags: stored(true),
    });
    expect((await newer({})).available).toBe(true);
  });

  it('a stored flag overrides the env default both ways', async () => {
    const off = createFaceSignupAvailability({ config: READY, flags: stored(false) });
    expect(await off({})).toEqual({ available: false, phoneRequired: true, blocks: ['flag_off'] });
    const on = createFaceSignupAvailability({
      config: { ...READY, FACE_SIGNUP_ENABLED: false },
      flags: stored(true),
    });
    expect((await on({})).available).toBe(true);
  });

  it('lists every block at once, for the staff page', async () => {
    const check = createFaceSignupAvailability({
      config: { FACE_SIGNUP_ENABLED: false, SMS_PROVIDER: 'off', FACE_PROVIDER: 'off' },
      flags: null,
    });
    expect(await check()).toEqual({
      available: false,
      phoneRequired: true,
      blocks: ['flag_off', 'sms_off', 'face_off', 'app_version', 'privacy_notice'],
    });
  });

  it('the env default is off unless FACE_SIGNUP_ENABLED is true', () => {
    expect(faceSignupDefault({})).toBe(false);
    expect(faceSignupDefault({ FACE_SIGNUP_ENABLED: false })).toBe(false);
    expect(faceSignupDefault({ FACE_SIGNUP_ENABLED: true })).toBe(true);
  });
});

describe('face sign-up without the phone step (Phase 31, ADR 0144)', () => {
  const NO_PHONE = { ...READY, FACE_SIGNUP_PHONE_REQUIRED: false };

  it('ignores SMS_PROVIDER when the phone step is not required', async () => {
    const check = createFaceSignupAvailability({
      config: { ...NO_PHONE, SMS_PROVIDER: 'off' },
      flags: stored(undefined),
    });
    expect(await check({})).toEqual({ available: true, phoneRequired: false, blocks: [] });
  });

  it('still needs the flag, face checks and the minimum app version', async () => {
    for (const [config, flag, block] of /** @type {const} */ ([
      [{ ...NO_PHONE, SMS_PROVIDER: 'off' }, false, 'flag_off'],
      [{ ...NO_PHONE, SMS_PROVIDER: 'off', FACE_PROVIDER: 'off' }, true, 'face_off'],
      [
        { ...NO_PHONE, SMS_PROVIDER: 'off', APP_MIN_SUPPORTED_VERSION: '1.0.0' },
        true,
        'app_version',
      ],
    ])) {
      const check = createFaceSignupAvailability({ config, flags: stored(flag) });
      expect(await check({})).toEqual({ available: false, phoneRequired: false, blocks: [block] });
    }
  });

  it('refuses with SMS off while the phone step is required (the default)', async () => {
    const check = createFaceSignupAvailability({
      config: { ...READY, SMS_PROVIDER: 'off' },
      flags: stored(true),
    });
    expect(await check({})).toEqual({ available: false, phoneRequired: true, blocks: ['sms_off'] });
  });

  it('requires the phone step unless FACE_SIGNUP_PHONE_REQUIRED is false', () => {
    expect(facePhoneRequired({})).toBe(true);
    expect(facePhoneRequired({ FACE_SIGNUP_PHONE_REQUIRED: true })).toBe(true);
    expect(facePhoneRequired({ FACE_SIGNUP_PHONE_REQUIRED: false })).toBe(false);
  });
});

describe('face sign-up needs the face privacy notice (Phase 32, ADR 0145)', () => {
  it('is refused while PRIVACY_NOTICE_VERSION does not describe the face route', async () => {
    for (const version of [undefined, '2026-12-draft-4', '2026-11-draft', 'made-up']) {
      const check = createFaceSignupAvailability({
        config: { ...READY, FACE_SIGNUP_PHONE_REQUIRED: false, PRIVACY_NOTICE_VERSION: version },
        flags: stored(true),
      });
      expect(await check({})).toEqual({
        available: false,
        phoneRequired: false,
        blocks: ['privacy_notice'],
      });
    }
  });

  it('every face notice version ships in the apps and covers the route', async () => {
    const { FACE_SIGNUP_NOTICES } = await import('@vouch/contracts');
    const { privacyNotice } = await import('@vouch/i18n/privacy-notice');
    expect(FACE_SIGNUP_NOTICES.length).toBeGreaterThan(0);
    for (const version of FACE_SIGNUP_NOTICES) {
      const text = JSON.stringify(privacyNotice(version));
      for (const needed of [
        /live face check/,
        /separate consent/,
        /Amazon Web Services/,
        /processor/,
        /Automated decision/,
        /moderator/,
        /withdraw/,
        /deleted/,
        /does not show that you are a student/,
      ])
        expect(text).toMatch(needed);
    }
  });
});

describe('face sign-up needs a private bucket in production (upload fix, ADR 0146)', () => {
  it('is refused in production without R2_PRIVATE_BUCKET, with its own reason', async () => {
    const without = createFaceSignupAvailability({
      config: { ...READY, NODE_ENV: 'production' },
      flags: stored(true),
    });
    expect(await without({})).toEqual({
      available: false,
      phoneRequired: true,
      blocks: ['private_bucket'],
    });
    const withBucket = createFaceSignupAvailability({
      config: { ...READY, NODE_ENV: 'production', R2_PRIVATE_BUCKET: 'vouch-prod-private' },
      flags: stored(true),
    });
    expect(await withBucket({})).toEqual({ available: true, phoneRequired: true, blocks: [] });
  });

  it('development and tests may keep verification images in the one bucket', async () => {
    for (const NODE_ENV of ['development', 'test']) {
      const check = createFaceSignupAvailability({
        config: { ...READY, NODE_ENV },
        flags: stored(true),
      });
      expect((await check({})).available).toBe(true);
    }
  });
});
