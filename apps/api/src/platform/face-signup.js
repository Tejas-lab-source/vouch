// @ts-check
import { FACE_SIGNUP_MIN_APP_VERSION } from '@vouch/contracts';
import { compareVersions } from './flags.js';

/** The runtime flag of the phone + face sign-up (Phase 30, ADR 0138). */
export const FACE_SIGNUP_FLAG = 'auth.face_signup.v1';

/**
 * Why face sign-up is unavailable, as stable codes (shown to staff, never to users):
 * - `flag_off`: the flag (stored, or its env default) is off
 * - `sms_off`: `SMS_PROVIDER=off`
 * - `face_off`: `FACE_PROVIDER=off`
 * - `app_version`: `APP_MIN_SUPPORTED_VERSION` is below the first app that shows face accounts
 * @typedef {'flag_off' | 'sms_off' | 'face_off' | 'app_version'} FaceSignupBlock
 */

/**
 * The env default of the flag while none is stored: `FACE_SIGNUP_ENABLED`, off unless set
 * (`.env.example` and the test harness set it).
 * @param {{ FACE_SIGNUP_ENABLED?: boolean }} config
 * @returns {boolean}
 */
export function faceSignupDefault(config) {
  return config.FACE_SIGNUP_ENABLED === true;
}

/**
 * The one combined check (owner correction A1): new face sign-ups are on only when the flag is
 * on AND SMS and face checks are configured AND old apps are made to update. A stored flag on the
 * admin Flags page cannot bypass it. Used by every sign-up endpoint and by `GET /v1/config`.
 * Existing face accounts never depend on it (signing in, finishing, review).
 * @param {{
 *   config: { FACE_SIGNUP_ENABLED?: boolean, SMS_PROVIDER?: string, FACE_PROVIDER?: string, APP_MIN_SUPPORTED_VERSION?: string },
 *   flags?: { isEnabledOr?: (key: string, subject: any, fallback: boolean) => Promise<boolean> } | null,
 * }} deps
 */
export function createFaceSignupAvailability({ config, flags }) {
  /**
   * @param {import('./flags.js').FlagSubject} [subject]
   * @returns {Promise<{ available: boolean, blocks: FaceSignupBlock[] }>}
   */
  return async function availability(subject = {}) {
    /** @type {FaceSignupBlock[]} */
    const blocks = [];
    const fallback = faceSignupDefault(config);
    const flagOn = flags?.isEnabledOr
      ? await flags.isEnabledOr('auth.face_signup.v1', subject, fallback)
      : fallback;
    if (!flagOn) blocks.push('flag_off');
    if (config.SMS_PROVIDER === 'off') blocks.push('sms_off');
    if (config.FACE_PROVIDER === 'off') blocks.push('face_off');
    if (
      compareVersions(config.APP_MIN_SUPPORTED_VERSION ?? '0.0.0', FACE_SIGNUP_MIN_APP_VERSION) < 0
    )
      blocks.push('app_version');
    return { available: blocks.length === 0, blocks };
  };
}
