// @ts-check
import { describe, expect, it } from 'vitest';
import { createOffSms } from '../../../src/modules/identity/adapters/sms/off.js';
import { createOffFaceVerification } from '../../../src/modules/safety/adapters/face/off.js';
import { createManualModeration } from '../../../src/modules/safety/adapters/moderation/manual.js';
import { imageModerationStep } from '../../../src/modules/safety/application/content-checks.js';
import { loadConfig } from '../../../src/platform/config.js';
import { generateSecrets } from '../../../../../scripts/gen-secrets.js';
import { testEnv } from '../../platform/helpers.js';

const T = { rejectConfidence: 80, reviewConfidence: 50, minorAge: 18 };

/**
 * A production environment with every free service set and every paid one off: the setup the
 * owner starts with before buying MSG91 and AWS.
 * @param {Record<string, string>} [overrides]
 */
function launchEnv(overrides = {}) {
  const secrets = generateSecrets('production');
  return testEnv({
    ...secrets,
    NODE_ENV: 'production',
    DEPLOY_ENV: 'production',
    R2_ENDPOINT: '',
    R2_ACCOUNT_ID: 'account',
    WEB_APP_URL: 'https://app.vouch.test',
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 're_test',
    EMAIL_FROM: 'login@mail.vouch.test',
    CAPTCHA_PROVIDER: 'turnstile',
    TURNSTILE_SECRET_KEY: 'turnstile-secret',
    PUSH_PROVIDER: 'expo',
    MODERATION_PROVIDER: 'manual',
    SMS_PROVIDER: 'off',
    FACE_PROVIDER: 'off',
    ID_CARD_FALLBACK: 'false',
    FACE_SIGNUP_ENABLED: 'false',
    ...overrides,
  });
}

/** @param {Record<string, string | undefined>} env */
const clean = (env) =>
  Object.fromEntries(Object.entries(env).filter(([, v]) => v !== '' && v !== undefined));

describe('production before the paid services are bought', () => {
  it('starts with SMS and face checks off and every photo sent to a moderator', () => {
    const config = loadConfig(clean(launchEnv()));
    expect(config.SMS_PROVIDER).toBe('off');
    expect(config.FACE_PROVIDER).toBe('off');
    expect(config.MODERATION_PROVIDER).toBe('manual');
    expect(config.ID_CARD_FALLBACK).toBe(false);
  });

  it('refuses to start with the ID-card sign-up on while SMS or face checks are off', () => {
    expect(() => loadConfig(clean(launchEnv({ ID_CARD_FALLBACK: 'true' })))).toThrow(
      /ID_CARD_FALLBACK/,
    );
  });

  it('refuses to start with face sign-up on while SMS or face checks are off (Phase 30, A1)', () => {
    expect(() => loadConfig(clean(launchEnv({ FACE_SIGNUP_ENABLED: 'true' })))).toThrow(
      /FACE_SIGNUP_ENABLED/,
    );
  });

  it('refuses to start with face sign-up on while old apps are still allowed (Phase 30, A1)', () => {
    const paid = {
      SMS_PROVIDER: 'msg91',
      MSG91_AUTH_KEY: 'k',
      MSG91_TEMPLATE_ID: 't',
      FACE_PROVIDER: 'rekognition',
      FACE_AWS_ACCESS_KEY_ID: 'AKIA',
      FACE_AWS_SECRET_ACCESS_KEY: 's',
    };
    expect(() => loadConfig(clean(launchEnv({ ...paid, FACE_SIGNUP_ENABLED: 'true' })))).toThrow(
      /APP_MIN_SUPPORTED_VERSION 1\.1\.0/,
    );
  });

  it('starts face sign-up with SMS off when the phone step is off (Phase 31, ADR 0144)', () => {
    const face = {
      FACE_PROVIDER: 'rekognition',
      FACE_AWS_ACCESS_KEY_ID: 'AKIA',
      FACE_AWS_SECRET_ACCESS_KEY: 's',
      FACE_LIVENESS_CLIENT_ROLE_ARN: 'arn:aws:iam::123456789012:role/vouch-liveness',
      APP_MIN_SUPPORTED_VERSION: '1.1.0',
    };
    // SMS off and the phone step required (the default): refused, as in Phase 30.
    expect(() => loadConfig(clean(launchEnv({ ...face, FACE_SIGNUP_ENABLED: 'true' })))).toThrow(
      /FACE_SIGNUP_ENABLED.*SMS_PROVIDER/,
    );
    // SMS off and the phone step off: starts, and the ID-card route stays off.
    const config = loadConfig(
      clean(
        launchEnv({ ...face, FACE_SIGNUP_ENABLED: 'true', FACE_SIGNUP_PHONE_REQUIRED: 'false' }),
      ),
    );
    expect(config.FACE_SIGNUP_PHONE_REQUIRED).toBe(false);
    expect(config.SMS_PROVIDER).toBe('off');
    expect(config.ID_CARD_FALLBACK).toBe(false);
    // Face checks are still needed.
    expect(() =>
      loadConfig(
        clean(launchEnv({ FACE_SIGNUP_ENABLED: 'true', FACE_SIGNUP_PHONE_REQUIRED: 'false' })),
      ),
    ).toThrow(/FACE_SIGNUP_ENABLED.*FACE_PROVIDER/);
    // The phone step is required unless set otherwise.
    expect(loadConfig(clean(launchEnv())).FACE_SIGNUP_PHONE_REQUIRED).toBe(true);
  });

  it('still refuses the development providers in production', () => {
    expect(() => loadConfig(clean(launchEnv({ MODERATION_PROVIDER: 'dev' })))).toThrow(
      /MODERATION_PROVIDER/,
    );
    expect(() => loadConfig(clean(launchEnv({ SMS_PROVIDER: 'dev' })))).toThrow(/SMS_PROVIDER/);
    expect(() => loadConfig(clean(launchEnv({ FACE_PROVIDER: 'dev' })))).toThrow(/FACE_PROVIDER/);
  });

  it('uses Cloudflare R2 with the auto signing region by default', () => {
    const config = loadConfig(clean(launchEnv()));
    expect(config.R2_ENDPOINT).toBeUndefined();
    expect(config.R2_REGION).toBe('auto');
  });

  it('accepts an https S3-compatible store (Supabase Storage) with its region', () => {
    const config = loadConfig(
      clean(
        launchEnv({
          R2_ACCOUNT_ID: '',
          R2_ENDPOINT: 'https://project.supabase.co/storage/v1/s3',
          R2_REGION: 'ap-south-1',
        }),
      ),
    );
    expect(config.R2_ENDPOINT).toBe('https://project.supabase.co/storage/v1/s3');
    expect(config.R2_REGION).toBe('ap-south-1');
  });

  it('refuses a plain-http storage endpoint in production', () => {
    expect(() =>
      loadConfig(clean(launchEnv({ R2_ENDPOINT: 'http://localhost:8333', R2_ACCOUNT_ID: '' }))),
    ).toThrow(/R2_ENDPOINT/);
  });

  it('manual moderation never approves a photo: it always goes to review', async () => {
    const step = imageModerationStep({ moderation: createManualModeration(), thresholds: T });
    const verdict = await step.run({ kind: 'photo', image: new Uint8Array([1, 2, 3]) });
    expect(verdict.verdict).toBe('review');
    expect(verdict.provider).toBe('manual');
    expect(verdict.reasons.join(' ')).toMatch(/moderator/);
  });

  it('phone codes and face checks answer FEATURE_DISABLED; deleting a face is a no-op', async () => {
    await expect(
      createOffSms().sendOtp({ to: '+919800000000', code: '123456' }),
    ).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
    const face = createOffFaceVerification();
    await expect(face.createLivenessSession()).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
    await expect(face.searchFace(Buffer.from('x'), 95)).rejects.toMatchObject({
      code: 'FEATURE_DISABLED',
    });
    await expect(face.deleteFace('face-1')).resolves.toBeUndefined();
  });
});

describe('Render Blueprint safety for face sign-up (Phase 32, ADR 0145)', () => {
  it('starts in production with FACE_PROVIDER and SMS_PROVIDER missing or empty, meaning off', () => {
    for (const value of [undefined, '']) {
      const env = { ...clean(launchEnv()), FACE_PROVIDER: value, SMS_PROVIDER: value };
      const config = loadConfig(env);
      expect(config.FACE_PROVIDER).toBe('off');
      expect(config.SMS_PROVIDER).toBe('off');
    }
    // Development keeps its own default.
    expect(loadConfig(testEnv()).FACE_PROVIDER).toBe('dev');
  });

  it('keeps every face setting the owner changes out of Blueprint syncs, and never on by default', async () => {
    const { readFileSync } = await import('node:fs');
    const yaml = readFileSync(new URL('../../../../../render.free.yaml', import.meta.url), 'utf8');
    for (const key of [
      'FACE_PROVIDER',
      'FACE_SIGNUP_ENABLED',
      'PRIVACY_NOTICE_VERSION',
      'APP_MIN_SUPPORTED_VERSION',
      'FACE_DAILY_CAP',
      'FACE_AWS_ACCESS_KEY_ID',
      'FACE_AWS_SECRET_ACCESS_KEY',
      'FACE_LIVENESS_CLIENT_ROLE_ARN',
    ]) {
      expect(yaml, key).toMatch(new RegExp(`\\{ key: ${key}, sync: false \\}`));
      expect(yaml, key).not.toMatch(new RegExp(`\\{ key: ${key}, value:`));
    }
    // Nothing in the file turns face sign-up or the face provider on.
    expect(yaml).not.toMatch(/FACE_SIGNUP_ENABLED, value: '?true/);
    expect(yaml).not.toMatch(/FACE_PROVIDER, value: '?rekognition/);
  });

  it('the web and admin apps send a version that APP_MIN_SUPPORTED_VERSION=1.1.0 accepts', async () => {
    const { readFileSync } = await import('node:fs');
    const { FACE_SIGNUP_MIN_APP_VERSION } = await import('@vouch/contracts');
    const { compareVersions } = await import('../../../src/platform/flags.js');
    for (const app of ['web', 'admin']) {
      const src = readFileSync(
        new URL(`../../../../${app}/src/shared/config/index.js`, import.meta.url),
        'utf8',
      );
      const version = /APP_VERSION = '(\d+\.\d+\.\d+)'/.exec(src)?.[1] ?? '0.0.0';
      expect(compareVersions(version, FACE_SIGNUP_MIN_APP_VERSION), app).toBeGreaterThanOrEqual(0);
    }
  });
});
