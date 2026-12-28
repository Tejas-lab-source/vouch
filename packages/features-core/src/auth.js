// @ts-check
import { ApiError, requestOtp, verifyOtp } from '@vouch/api-client';

/**
 * The sign-in flow as a small state machine, shared by web and mobile (Phase 11).
 *
 *   signedOut ──requestCode──▶ codeSent ──verify──▶ signedIn
 *                                 │  └─SIGNUP_DETAILS_REQUIRED─▶ needsDetails ──verify(+details)──▶ signedIn
 *                                 └─wrong / expired code: stays, with an error key
 *
 * Errors become i18n keys, so screens never show server text they do not control.
 * @typedef {{ step: 'signedOut' } | { step: 'codeSent', email: string } | { step: 'needsDetails', email: string, code: string, college?: { name: string, shortName: string | null } } | { step: 'signedIn' }} AuthState
 */

/** Server error codes → i18n keys shown to the user. */
const ERROR_KEYS = new Map([
  ['EMAIL_DOMAIN_NOT_ALLOWED', 'auth.email.notAllowed'],
  ['VALIDATION_FAILED', 'auth.email.invalid'],
  ['OTP_INVALID', 'auth.code.invalid'],
  ['OTP_EXPIRED', 'auth.code.expired'],
  ['OTP_ATTEMPTS_EXHAUSTED', 'auth.code.expired'],
  ['UNDERAGE', 'auth.signup.underage'],
  ['INVITE_CODE_REQUIRED', 'auth.signup.invite.required'],
  ['INVITE_CODE_INVALID', 'auth.signup.invite.invalid'],
  ['ACCOUNT_BANNED', 'auth.banned'],
  ['SIGNED_IN_ELSEWHERE', 'auth.signedInElsewhere'],
  ['SECURITY_LINK_INVALID', 'security.notMe.invalid'],
  ['ACCOUNT_PENDING_REVIEW', 'auth.pendingReview'],
  // Phase 30 (ADR 0138): the phone check expired or was used; verify the number again.
  ['SIGNUP_TICKET_INVALID', 'auth.face.ticketInvalid'],
  ['STUDENT_VERIFICATION_REQUIRED', 'student.required.body'],
  ['RATE_LIMITED', 'auth.rateLimited'],
  ['NETWORK', 'common.offline'],
]);

/** @param {unknown} error @returns {import('@vouch/i18n').MessageKey} */
export function errorKey(error) {
  const code = error instanceof ApiError ? error.code : '';
  return /** @type {any} */ (ERROR_KEYS.get(code) ?? 'common.error');
}

/**
 * @param {{
 *   client: import('@vouch/api-client').ApiClient,
 *   session: import('@vouch/api-client').Session,
 *   platform: 'ios' | 'android' | 'web',
 *   appVersion: string,
 *   captchaToken: () => Promise<string>,
 *   installId?: () => string | null | Promise<string | null>,
 * }} deps  `installId` (Phase 15A) is a random id kept per installation, so the server can
 *   tell a known device from a new one (login alerts). It is hashed server-side.
 */
export function createAuthFlow({ client, session, platform, appVersion, captchaToken, installId }) {
  async function deviceInfo() {
    const id = installId ? await installId() : null;
    return { platform, appVersion, ...(id ? { installId: id } : {}) };
  }
  return {
    /**
     * `idCard` (Phase 15A, Path 2): a personal email, for students without a college email.
     * @param {string} email @param {{ idCard?: boolean }} [options] @returns {Promise<AuthState>}
     */
    async requestCode(email, { idCard = false } = {}) {
      await requestOtp(client, {
        body: {
          email,
          turnstileToken: await captchaToken(),
          ...(idCard ? { verification: /** @type {const} */ ('id_card') } : {}),
        },
      });
      return { step: 'codeSent', email };
    },
    /**
     * Verifies the code. A new account answers SIGNUP_DETAILS_REQUIRED (the code is kept) and
     * the flow asks for the birth date, consent and (at invite-only colleges) an invite code.
     * An invite error keeps the step: the code is still valid, so the user fixes the invite.
     * Path 2 (`idCard`) sign-ups add the college and the separate biometric consent.
     * @param {{ email: string, code: string, idCard?: boolean, signup?: { birthDate: string, gradYear?: number, inviteCode?: string, collegeId?: string, biometricConsent?: true, consent: { noticeVersion: string, purposes: string[] } } }} input
     * @returns {Promise<AuthState>}
     */
    async verify({ email, code, signup, idCard = false }) {
      try {
        const result = await verifyOtp(client, {
          body: {
            email,
            code,
            device: await deviceInfo(),
            tokenTransport: session.transport,
            ...(signup ? { signup } : {}),
            ...(idCard ? { verification: /** @type {const} */ ('id_card') } : {}),
          },
        });
        await session.accept(result.tokens);
        return { step: 'signedIn' };
      } catch (error) {
        if (error instanceof ApiError && error.code === 'SIGNUP_DETAILS_REQUIRED') {
          // Phase 24 (D8): the college that verified this email, shown read-only.
          const details =
            /** @type {{ collegeName?: unknown, collegeShortName?: unknown } | undefined} */ (
              error.details
            );
          return typeof details?.collegeName === 'string'
            ? {
                step: 'needsDetails',
                email,
                code,
                college: {
                  name: details.collegeName,
                  shortName:
                    typeof details.collegeShortName === 'string' ? details.collegeShortName : null,
                },
              }
            : { step: 'needsDetails', email, code };
        }
        throw error;
      }
    },
  };
}

/** Where the installation id lives in Prefs. */
export const INSTALL_ID_KEY = 'vouch.installId';

/**
 * A random id per installation, made once and kept in Prefs (Phase 15A, ADR 0031): the server
 * uses its hash to tell a known device from a new one (login alerts). It identifies nothing
 * beyond "this install", is never shown, and goes when the app is removed.
 * @param {import('./onboarding/index.js').Prefs} prefs
 * @param {() => string} newId  A UUID generator.
 * @returns {() => Promise<string>}
 */
export function createInstallId(prefs, newId) {
  /** @type {Promise<string> | null} */
  let cached = null;
  return () => {
    cached ??= (async () => {
      const known = await prefs.get(INSTALL_ID_KEY);
      if (known && /^[0-9a-f-]{36}$/i.test(known)) return known;
      const id = newId();
      await prefs.set(INSTALL_ID_KEY, id);
      return id;
    })();
    return cached;
  };
}

/**
 * The notice to show on the sign-in screen for why the last session ended (Phase 15A), as an
 * i18n key, or null.
 * @param {{ endedReason?: () => string | null }} session
 * @returns {'auth.signedInElsewhere' | 'auth.signedOutBanned' | null}
 */
export function endedNoticeKey(session) {
  const reason = session.endedReason?.() ?? null;
  if (reason === 'signed_in_elsewhere') return 'auth.signedInElsewhere';
  if (reason === 'banned') return 'auth.signedOutBanned';
  return null;
}
