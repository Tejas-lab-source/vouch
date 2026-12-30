// @ts-check
import { FACE_SIGNUP_MIN_APP_VERSION, FACE_SIGNUP_NOTICES } from '@vouch/contracts';
import { noticePlaceholders } from '@vouch/i18n/placeholders';
import { privacyNotice } from '@vouch/i18n/privacy-notice';
import { compareVersions } from './flags.js';

/** The runtime flag of the phone + face sign-up (Phase 30, ADR 0138). */
export const FACE_SIGNUP_FLAG = 'auth.face_signup.v1';

/**
 * Why face sign-up is unavailable, as stable codes (shown to staff, never to users):
 * - `flag_off`: the flag (stored, or its env default) is off
 * - `sms_off`: `SMS_PROVIDER=off` while the phone step is required (Phase 31: not a block when
 *   `FACE_SIGNUP_PHONE_REQUIRED=false`)
 * - `face_off`: `FACE_PROVIDER=off`
 * - `app_version`: `APP_MIN_SUPPORTED_VERSION` is below the first app that shows face accounts
 * - `privacy_notice` (Phase 32): `PRIVACY_NOTICE_VERSION` is not a notice that describes the face
 *   route (`FACE_SIGNUP_NOTICES`), so a new face member could not have accepted it, or that notice
 *   still has an unfilled placeholder (a bracketed field or a `.example` address)
 * @typedef {'flag_off' | 'sms_off' | 'face_off' | 'app_version' | 'privacy_notice' | 'private_bucket'} FaceSignupBlock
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
 * Phase 31 (ADR 0144): whether a new face sign-up must verify a phone first
 * (`FACE_SIGNUP_PHONE_REQUIRED`, default true). Read once per request from the settings, so
 * changing it needs no code change.
 * @param {{ FACE_SIGNUP_PHONE_REQUIRED?: boolean }} config
 * @returns {boolean}
 */
export function facePhoneRequired(config) {
  return config.FACE_SIGNUP_PHONE_REQUIRED !== false;
}

/**
 * The one combined check (owner correction A1): new face sign-ups are on only when the flag is
 * on AND face checks are configured AND old apps are made to update AND, while the phone step is
 * required (Phase 31), SMS is configured AND (Phase 32) the privacy notice describes the face route AND (ADR 0146), in production, a private bucket holds verification images. A stored flag on the admin Flags page cannot bypass it.
 * Used by every sign-up endpoint and by `GET /v1/config`. Existing face accounts never depend on
 * it (signing in, finishing, review). `phoneRequired` tells the callers which route is open.
 * @param {{
 *   config: { FACE_SIGNUP_ENABLED?: boolean, FACE_SIGNUP_PHONE_REQUIRED?: boolean, SMS_PROVIDER?: string, FACE_PROVIDER?: string, APP_MIN_SUPPORTED_VERSION?: string, PRIVACY_NOTICE_VERSION?: string, NODE_ENV?: string, R2_PRIVATE_BUCKET?: string },
 *   flags?: { isEnabledOr?: (key: string, subject: any, fallback: boolean) => Promise<boolean> } | null,
 * }} deps
 */
export function createFaceSignupAvailability({ config, flags }) {
  /**
   * @param {import('./flags.js').FlagSubject} [subject]
   * @returns {Promise<{ available: boolean, phoneRequired: boolean, blocks: FaceSignupBlock[] }>}
   */
  return async function availability(subject = {}) {
    /** @type {FaceSignupBlock[]} */
    const blocks = [];
    const fallback = faceSignupDefault(config);
    const flagOn = flags?.isEnabledOr
      ? await flags.isEnabledOr('auth.face_signup.v1', subject, fallback)
      : fallback;
    if (!flagOn) blocks.push('flag_off');
    const phoneRequired = facePhoneRequired(config);
    if (phoneRequired && config.SMS_PROVIDER === 'off') blocks.push('sms_off');
    if (config.FACE_PROVIDER === 'off') blocks.push('face_off');
    if (
      compareVersions(config.APP_MIN_SUPPORTED_VERSION ?? '0.0.0', FACE_SIGNUP_MIN_APP_VERSION) < 0
    )
      blocks.push('app_version');
    if (!faceNoticeReady(config.PRIVACY_NOTICE_VERSION)) blocks.push('privacy_notice');
    // Upload fix (ADR 0146): in production, verification images go only to a private bucket.
    if (config.NODE_ENV === 'production' && !config.R2_PRIVATE_BUCKET)
      blocks.push('private_bucket');
    return { available: blocks.length === 0, phoneRequired, blocks };
  };
}

/**
 * Whether the configured notice describes the face route and is completely filled in (Phase 32).
 * An unknown version is not ready (fail closed).
 * @param {string | undefined} version
 * @param {(version: string) => import('@vouch/i18n/privacy-notice').PrivacyNotice | null} [lookup]
 */
export function faceNoticeReady(version, lookup = privacyNotice) {
  if (!version || !FACE_SIGNUP_NOTICES.includes(version)) return false;
  const notice = lookup(version);
  return notice !== null && noticePlaceholders(notice).length === 0;
}
