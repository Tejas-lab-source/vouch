// @ts-check
import {
  ApiError,
  joinWaitlist,
  leaveWaitlist,
  requestOtp,
  requestSignupPhoneOtp,
  verifyOtp,
  verifySignupPhone,
} from '@vouch/api-client';

/**
 * The sign-in flow as a small state machine, shared by web and mobile (Phase 11).
 *
 *   signedOut ──requestCode──▶ codeSent ──verify──▶ signedIn
 *                                 │  └─SIGNUP_DETAILS_REQUIRED─▶ needsDetails ──verify(+details)──▶ signedIn
 *                                 └─wrong / expired code: stays, with an error key
 *
 * Phase 30 (ADR 0138), phone + face sign-up for people without a college email:
 *
 *   signedOut ──requestPhoneCode──▶ phoneCodeSent ──verifyPhoneCode──▶ faceEmail (ticket)
 *     ──requestCode(face)──▶ codeSent ──verify(face)──▶ needsDetails ──verify(+details)──▶ signedIn
 *
 * Phase 31 (ADR 0144): while `GET /v1/config` says `faceSignup.phoneRequired: false`, the phone
 * steps are skipped: `startFaceWithoutPhone()` goes straight to `faceEmail`, with no ticket.
 *
 * The single-use ticket lives only in this state (memory): never stored, logged or sent anywhere
 * but the sign-up request. The account starts `pending_review`; the reference photo and live check
 * follow on the verify screen.
 *
 * Errors become i18n keys, so screens never show server text they do not control.
 * @typedef {{ ticket: string | null, deviceId: string, expiresAt: string | null, phone: string | null }} FaceTicket
 *   `ticket` and `phone` are null when the sign-up has no phone step (Phase 31).
 * @typedef {{ step: 'signedOut' } | { step: 'phoneCodeSent', phone: string } | { step: 'faceEmail', face: FaceTicket } | { step: 'codeSent', email: string, face?: FaceTicket } | { step: 'needsDetails', email: string, code: string, face?: FaceTicket, college?: { name: string, shortName: string | null }, inviteRequired?: boolean } | { step: 'signedIn' }} AuthState
 */

/** Server error codes → i18n keys shown to the user. */
const ERROR_KEYS = new Map([
  ['EMAIL_DOMAIN_NOT_ALLOWED', 'auth.email.notAllowed'],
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
  ['PHONE_IN_USE', 'auth.face.phoneInUse'],
  ['CAPTCHA_FAILED', 'auth.face.captcha'],
  ['TEMPORARILY_UNAVAILABLE', 'auth.face.tryLater'],
  ['RATE_LIMITED', 'auth.rateLimited'],
  // Phase 32 (ADR 0145): the person's own daily face checks, and the service-wide daily cap.
  ['FACE_CHECK_LIMIT', 'face.error.limit'],
  ['FACE_CHECKS_PAUSED', 'face.error.paused'],
  ['NETWORK', 'common.offline'],
  // Upload fix (ADR 0146): every way sending a photo can fail has its own message.
  ['FILE_TOO_LARGE', 'upload.error.tooLarge'],
  ['UNSUPPORTED_MEDIA_TYPE', 'upload.error.type'],
  ['IMAGE_UNREADABLE', 'upload.error.unreadable'],
  ['STORAGE_UNAVAILABLE', 'upload.error.storage'],
  ['VERIFICATION_STEP_MISSING', 'upload.error.step'],
  ['UPLOAD_NOT_UPLOADED', 'upload.error.again'],
  ['UPLOAD_FAILED', 'upload.error.again'],
  // Phase 33 (stage 1): each says what happened and what to do next, instead of "Something
  // went wrong".
  ['UNAUTHENTICATED', 'error.signedOut'],
  ['REFRESH_TOKEN_INVALID', 'error.signedOut'],
  ['REFRESH_TOKEN_REUSED', 'error.signedOut'],
  ['FORBIDDEN', 'error.forbidden'],
  ['NOT_FOUND', 'error.notFound'],
  ['CONFLICT', 'error.conflict'],
  ['IDEMPOTENCY_KEY_REUSED', 'error.conflict'],
  ['INTERNAL', 'error.server'],
  ['APP_VERSION_UNSUPPORTED', 'error.update'],
  ['PROFILE_INCOMPLETE', 'error.profileIncomplete'],
  ['ONBOARDING_INCOMPLETE', 'error.profileIncomplete'],
  ['PHOTO_LIMIT_REACHED', 'error.photoLimit'],
  ['NOT_MATCHED', 'error.notMatched'],
  ['BLOCKED', 'error.blocked'],
  ['CONVERSATION_CLOSED', 'error.conversationClosed'],
  ['MESSAGE_REJECTED', 'error.messageRejected'],
  ['PROFILE_TEXT_REJECTED', 'error.textRejected'],
  ['FEATURE_RESTRICTED', 'error.restricted'],
  ['CONSENT_REQUIRED', 'error.consent'],
  ['NOT_SERVED', 'error.conflict'],
]);

/**
 * Phase 33: codes whose message depends on the screen. `VALIDATION_FAILED` said "Enter a valid
 * email address" everywhere, even on photos; now only the email steps say that.
 * @typedef {'form' | 'email' | 'face'} ErrorContext
 */
const CONTEXT_KEYS = {
  VALIDATION_FAILED: { email: 'auth.email.invalid', face: 'error.form', form: 'error.form' },
  FEATURE_DISABLED: {
    email: 'error.unavailable',
    face: 'auth.face.unavailable',
    form: 'error.unavailable',
  },
};

/**
 * The message for a failed request: what happened and what to do next.
 * @param {unknown} error @param {ErrorContext} [context] the screen: `email` on the steps that
 *   ask for an email address, `face` on the face sign-up steps, otherwise `form`
 * @returns {import('@vouch/i18n').MessageKey}
 */
export function errorKey(error, context = 'form') {
  const code = error instanceof ApiError ? error.code : '';
  const byContext = new Map(Object.entries(CONTEXT_KEYS)).get(code);
  if (byContext) return /** @type {any} */ (new Map(Object.entries(byContext)).get(context));
  if (
    code === 'UNSUPPORTED_MEDIA_TYPE' &&
    /** @type {ApiError} */ (error).details?.format === 'heic'
  ) {
    return 'upload.error.heic';
  }
  // Too many photos at once (the server's image queue is full) rather than general overload.
  if (
    code === 'TEMPORARILY_UNAVAILABLE' &&
    /photos/i.test(/** @type {ApiError} */ (error).message)
  ) {
    return 'upload.error.busy';
  }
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
  /** The id the phone check is bound to: the installation id (a random UUID). */
  async function signupDeviceId() {
    const id = installId ? await installId() : null;
    if (!id)
      throw new ApiError({
        code: 'VALIDATION_FAILED',
        message: 'No installation id.',
        status: 400,
      });
    return id;
  }
  return {
    /**
     * Phase 30: sends an SMS code to the phone number (the server always answers "sent").
     * @param {string} phone @returns {Promise<AuthState>}
     */
    async requestPhoneCode(phone) {
      await requestSignupPhoneOtp(client, {
        body: { phone, turnstileToken: await captchaToken(), deviceId: await signupDeviceId() },
      });
      return { step: 'phoneCodeSent', phone };
    },
    /**
     * Phase 30: confirms the SMS code; the ticket it returns is kept in the flow's state only.
     * @param {string} phone @param {string} code @returns {Promise<AuthState>}
     */
    async verifyPhoneCode(phone, code) {
      const deviceId = await signupDeviceId();
      const result = await verifySignupPhone(client, { body: { phone, code, deviceId } });
      return {
        step: 'faceEmail',
        face: {
          ticket: result.signupTicket,
          deviceId,
          expiresAt: result.expiresAt,
          phone: result.phone,
        },
      };
    },
    /**
     * Phase 31 (ADR 0144): a face sign-up without the phone step (no SMS). The device id still
     * goes with the sign-up (the server limits sign-ups per device).
     * @returns {Promise<AuthState>}
     */
    async startFaceWithoutPhone() {
      return {
        step: 'faceEmail',
        face: { ticket: null, deviceId: await signupDeviceId(), expiresAt: null, phone: null },
      };
    },
    /**
     * `idCard` (Phase 15A, Path 2): a personal email, for students without a college email.
     * `face` (Phase 30): any email, after the phone check.
     * @param {string} email @param {{ idCard?: boolean, face?: FaceTicket }} [options] @returns {Promise<AuthState>}
     */
    async requestCode(email, { idCard = false, face } = {}) {
      await requestOtp(client, {
        body: {
          email,
          turnstileToken: await captchaToken(),
          ...(face
            ? { verification: /** @type {const} */ ('face'), deviceId: face.deviceId }
            : idCard
              ? { verification: /** @type {const} */ ('id_card') }
              : {}),
        },
      });
      return face ? { step: 'codeSent', email, face } : { step: 'codeSent', email };
    },
    /**
     * Phase 33, Stage 6 (`launch.waitlist.v1`): leave this email for a college that is not on
     * Vouch yet. `consent` must be true; `marketing` is off unless ticked. Returns the removal
     * code (keep it to leave the list later).
     * @param {string} email @param {{ marketing?: boolean }} [options]
     * @returns {Promise<string>}
     */
    async joinWaitlist(email, { marketing = false } = {}) {
      const res = await joinWaitlist(client, {
        body: { email, turnstileToken: await captchaToken(), consent: true, marketing },
      });
      return res.removeCode;
    },
    /** Deletes a waitlist entry. @param {string} email @param {string} removeCode */
    async leaveWaitlist(email, removeCode) {
      await leaveWaitlist(client, { body: { email, removeCode } });
    },
    /**
     * Verifies the code. A new account answers SIGNUP_DETAILS_REQUIRED (the code is kept) and
     * the flow asks for the birth date, consent and (at invite-only colleges) an invite code.
     * An invite error keeps the step: the code is still valid, so the user fixes the invite.
     * Path 2 (`idCard`) sign-ups add the college and the separate biometric consent.
     * Phase 30 (`face`): the ticket and its device id go with the sign-up details.
     * @param {{ email: string, code: string, idCard?: boolean, face?: FaceTicket, signup?: { birthDate: string, firstName?: string, gradYear?: number, inviteCode?: string, collegeId?: string, biometricConsent?: true, consent: { noticeVersion: string, purposes: string[] } } }} input
     * @returns {Promise<AuthState>}
     */
    async verify({ email, code, signup, idCard = false, face }) {
      try {
        const result = await verifyOtp(client, {
          body: {
            email,
            code,
            device: await deviceInfo(),
            tokenTransport: session.transport,
            ...(signup
              ? {
                  signup: face
                    ? {
                        ...signup,
                        ...(face.ticket ? { signupTicket: face.ticket } : {}),
                        signupDeviceId: face.deviceId,
                      }
                    : signup,
                }
              : {}),
            ...(face
              ? { verification: /** @type {const} */ ('face') }
              : idCard
                ? { verification: /** @type {const} */ ('id_card') }
                : {}),
          },
        });
        await session.accept(result.tokens);
        return { step: 'signedIn' };
      } catch (error) {
        if (error instanceof ApiError && error.code === 'SIGNUP_DETAILS_REQUIRED') {
          // Phase 24 (D8): the college that verified this email, shown read-only.
          const details =
            /** @type {{ collegeName?: unknown, collegeShortName?: unknown, inviteRequired?: unknown } | undefined} */ (
              error.details
            );
          // Phase 30: a face sign-up never shows a college as verified (it is only claimed).
          if (face) return { step: 'needsDetails', email, code, face };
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
                // Phase 33: hide the invite field only when the server says it is not needed.
                inviteRequired: details.inviteRequired !== false,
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
