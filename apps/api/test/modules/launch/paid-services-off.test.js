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

  it('still refuses the development providers in production', () => {
    expect(() => loadConfig(clean(launchEnv({ MODERATION_PROVIDER: 'dev' })))).toThrow(
      /MODERATION_PROVIDER/,
    );
    expect(() => loadConfig(clean(launchEnv({ SMS_PROVIDER: 'dev' })))).toThrow(/SMS_PROVIDER/);
    expect(() => loadConfig(clean(launchEnv({ FACE_PROVIDER: 'dev' })))).toThrow(/FACE_PROVIDER/);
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
