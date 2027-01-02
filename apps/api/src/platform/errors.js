// @ts-check
import { ServiceError, statusOf } from '@vouch/contracts';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { isRadarUrl, radarSafeError } from './radar-privacy.js';
import { getContext } from './context.js';

/** @typedef {import('@vouch/contracts').AppErrorCodeName} AppErrorCodeName */

/** Messages shown to clients for each error class; never derived from internal error text. */
const DEFAULT_MESSAGES = /** @type {const} */ ({
  VALIDATION_FAILED: 'The request is invalid.',
  UNAUTHENTICATED: 'Sign in to continue.',
  FORBIDDEN: 'You are not allowed to do this.',
  NOT_FOUND: 'Not found.',
  RATE_LIMITED: 'Too many requests. Try again later.',
  INTERNAL: 'Something went wrong.',
  TEMPORARILY_UNAVAILABLE: 'The service is temporarily unavailable. Try again shortly.',
  IDEMPOTENCY_KEY_REUSED: 'This Idempotency-Key was already used for a different request.',
  APP_VERSION_UNSUPPORTED: 'Update the app to continue.',
  FEATURE_DISABLED: 'This feature is not available yet.',
  FEATURE_RESTRICTED:
    'This feature is not available for your account right now. If you think this is a mistake, contact support.',
  CONSENT_REQUIRED: 'Agree to this first to continue.',
  EVENT_HOST_REQUIRED: 'Become a host first to create events.',
  EVENT_HOST_INELIGIBLE: 'You do not meet the requirements to host yet.',
  EVENT_TEXT_REJECTED:
    'Please change your text. Contact details, links, payment details and some words are not allowed.',
  EVENT_NOT_EDITABLE: 'This event can no longer be edited.',
  ADDRESS_NOT_AVAILABLE: 'The address is not available yet.',
  RADAR_HIDDEN: 'You are hidden on Radar right now.',
  RADAR_VISIBILITY_REQUIRED: 'Choose who can see you on Radar, then turn Radar on.',
  GOSSIP_ACCOUNT_TOO_NEW: 'Your account is too new to post on Gossip. Try again in a few days.',
  GOSSIP_COOLDOWN: 'Please wait a few minutes before posting again.',
  GOSSIP_DAILY_LIMIT: 'You have reached the posting limit for today. Try again tomorrow.',
  RADAR_NOT_ACTIVE: 'Radar is off. Turn it on to continue.',
  RADAR_ACCURACY_TOO_LOW:
    'Your phone could not find your location accurately enough. Move to an open area and try again.',
  CAPTCHA_FAILED: 'The security check failed. Try again.',
  EMAIL_DOMAIN_NOT_ALLOWED: 'Use the email address your college gave you.',
  OTP_INVALID: 'That code is not right.',
  INVITE_CODE_REQUIRED: 'Your college is invite-only for now. Enter your invite code.',
  INVITE_CODE_INVALID: 'That invite code is not valid, has expired or has been used up.',
  OTP_EXPIRED: 'The code has expired. Request a new one.',
  OTP_ATTEMPTS_EXHAUSTED: 'Too many wrong codes. Request a new one.',
  SIGNUP_DETAILS_REQUIRED:
    'Add your date of birth and accept the privacy notice to finish signing up.',
  UNDERAGE: 'You must be 18 or older to use Vouch.',
  REFRESH_TOKEN_INVALID: 'Your session has ended. Sign in again.',
  SIGNED_IN_ELSEWHERE:
    'You were logged out because your account was used on another device. Sign in again.',
  PHONE_IN_USE: 'This phone number is already used by another account.',
  FACE_CHECK_FAILED: 'The face check did not pass. Try again in good light, facing the camera.',
  FACE_CHECK_LIMIT: 'You have used today’s face checks. Try again tomorrow.',
  FACE_CHECKS_PAUSED: 'Face checks are paused for today. Try again tomorrow.',
  VERIFICATION_STEP_MISSING: 'Finish the earlier verification step first.',
  SIGNUP_TICKET_INVALID: 'Your phone check has expired. Verify your phone number again.',
  STUDENT_VERIFICATION_REQUIRED:
    'This part of Vouch is for verified students. Upload your student ID to unlock it.',
  GRAD_YEAR_ALREADY_SET: 'Your graduation year is already set. Re-verify to change it.',
  APPEAL_EXISTS: 'You have already appealed this ban. Sign in again later to see the decision.',
  LAWFUL_APPROVERS_UNAVAILABLE:
    'A lawful request needs another admin to approve it. Follow the manual runbook with the lawyer.',
  CLUB_ACCESS_REQUIRED: 'Only people with club access can post for this club.',
  CLUB_REQUEST_OPEN: 'You already have a club access request waiting for a decision.',
  CLUB_WRONG_COLLEGE: 'Only students of the club’s college can ask for club access.',
  CLUB_POSTERS_FULL: 'This club already has the most people allowed to post for it.',
  CLUB_DAILY_LIMIT: 'This club has posted the most it can today. Try again tomorrow.',
  LINK_NOT_ALLOWED: 'Use at most 2 links, each starting with https://, and no link shorteners.',
  POST_NOT_EDITABLE: 'This post can no longer be changed.',
  PROFILE_TEXT_REJECTED:
    'Please remove links and phone numbers from your bio and answers. People can share them in chat after matching.',
  PROFILE_PRIVACY_NO_COVER:
    'Private mode needs a clear photo of your face that matches your verified face. Add or choose one first.',
  PROFILE_PRIVACY_UNAVAILABLE: 'Profile privacy is not available yet.',
  ONBOARDING_INCOMPLETE: 'Finish the missing steps of your profile first.',
  DISCOVERY_CLUSTER_UNAVAILABLE: 'That cluster cannot be chosen right now.',
  DISCOVERY_FILTER_LOCKED:
    'Your profile is visible to your college only, so you discover your own college in your home cluster. Change it in Settings, Privacy.',
  COLLEGE_FILTER_NOT_AVAILABLE: 'Only my college is available in your home cluster only.',
  CAMPUS_REQUIRED: 'Choose your campus first.',
  BAN_EVASION_OVERRIDE_REQUIRED:
    'This face matches a banned account. Approve only with the override and a written reason.',
  SECURITY_LINK_INVALID:
    'This link has expired or was already used. Sign in to check your account.',
  REFRESH_TOKEN_REUSED: 'Your session has ended. Sign in again.',
  ACCOUNT_BANNED: 'This account has been suspended.',
  CONFLICT: 'This conflicts with the current state. Refresh and try again.',
  ACCOUNT_PENDING_REVIEW: 'Your account is being reviewed. We will let you know soon.',
  UNKNOWN_SECTION_TYPE: 'This profile section is not available.',
  PROFILE_INCOMPLETE: 'Finish your profile first.',
  UNSUPPORTED_MEDIA_TYPE: 'Upload a JPEG, PNG or WebP image.',
  FILE_TOO_LARGE: 'This file is too large.',
  // Upload fix (ADR 0146): the API could not write to storage; nothing plain was kept.
  STORAGE_UNAVAILABLE: 'Photos cannot be saved right now. Try again in a few minutes.',
  PHOTO_LIMIT_REACHED: 'You have reached the photo limit. Remove one to add another.',
  UPLOAD_NOT_UPLOADED: 'The upload did not finish. Try uploading again.',
  NOT_SERVED: 'Swipe on people from your deck.',
  NOT_MATCHED: 'This match has ended.',
  BLOCKED: 'This action is not available.',
  CONVERSATION_CLOSED: 'This conversation has ended.',
  NOT_A_MEMBER: 'You are not part of this conversation.',
  MESSAGE_REJECTED: 'This message could not be sent.',
  MFA_REQUIRED: 'Two-factor authentication is required.',
  IP_NOT_ALLOWED: 'Access from this network is not allowed.',
});

const MESSAGES_BY_CODE = new Map(Object.entries(DEFAULT_MESSAGES));

/** A failure that maps to the error envelope with a stable code (the kernel's ServiceError). */
export class AppError extends ServiceError {
  /**
   * @param {AppErrorCodeName} code
   * @param {{ status?: number, message?: string, details?: Record<string, unknown>, cause?: unknown }} [options]
   */
  constructor(code, options = {}) {
    super(code, {
      message: options.message ?? MESSAGES_BY_CODE.get(code) ?? code,
      details: options.details,
      cause: options.cause,
    });
    this.name = 'AppError';
    this.status = options.status ?? statusOf(code);
  }
}

/**
 * The error envelope body for any thrown value. Unknown errors become INTERNAL with a generic
 * message, so stack traces and internal messages never reach clients.
 * @param {unknown} error
 * @param {string} requestId
 * @returns {{ status: number, body: { error: { code: string, message: string, details?: Record<string, unknown>, requestId: string } } }}
 */
export function toErrorResponse(error, requestId) {
  if (error instanceof AppError) {
    return {
      status: error.status,
      body: {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
          requestId,
        },
      },
    };
  }
  return {
    status: 500,
    body: { error: { code: 'INTERNAL', message: DEFAULT_MESSAGES.INTERNAL, requestId } },
  };
}

/**
 * Converts framework errors (validation, rate limit, malformed JSON, 404) into AppErrors.
 * @param {any} error
 * @param {{ binary?: boolean }} [route]  `binary`: the route takes a raw image body.
 * @returns {unknown}
 */
export function normaliseError(error, { binary = false } = {}) {
  if (error instanceof AppError) return error;
  // Upload fix (ADR 0146): on an image upload route, a body over the limit is a file too large,
  // and a body that is not an image is an unsupported type.
  if (binary && error?.statusCode === 413) return new AppError('FILE_TOO_LARGE');
  if (binary && error?.statusCode === 415) {
    return new AppError('UNSUPPORTED_MEDIA_TYPE', { message: 'Send a JPEG, PNG or WebP image.' });
  }
  if (error instanceof ServiceError) {
    const custom = error.message !== error.code ? error.message : undefined;
    return new AppError(error.code, { message: custom, details: error.details, cause: error });
  }
  if (hasZodFastifySchemaValidationErrors(error)) {
    return new AppError('VALIDATION_FAILED', {
      details: {
        issues: error.validation.map((/** @type {any} */ v) => ({
          path: v.instancePath || v.params?.issue?.path?.join('.') || '',
          message: v.message,
        })),
        context: error.validationContext,
      },
    });
  }
  if (error?.statusCode === 429) return new AppError('RATE_LIMITED');
  if (error?.statusCode === 400 && error?.code?.startsWith?.('FST_ERR_CTP')) {
    return new AppError('VALIDATION_FAILED', { message: 'The request body is not valid JSON.' });
  }
  if (error?.statusCode === 413)
    return new AppError('VALIDATION_FAILED', { message: 'The request body is too large.' });
  if (error?.statusCode === 415) {
    return new AppError('UNSUPPORTED_MEDIA_TYPE', {
      message: 'Send the request body as application/json.',
    });
  }
  // Any other client error raised by Fastify itself is the caller's fault, never a 500.
  if (error?.code?.startsWith?.('FST_ERR') && error.statusCode >= 400 && error.statusCode < 500) {
    return new AppError('VALIDATION_FAILED');
  }
  return error;
}

/**
 * Fastify error handler: maps every error to the envelope; logs 5xx with the error.
 * @param {(error: unknown) => void} [report]  Called for 5xx errors (Sentry).
 * @returns {(error: unknown, request: import('fastify').FastifyRequest, reply: import('fastify').FastifyReply) => void}
 */
export function createErrorHandler(report = () => {}) {
  return (error, request, reply) => {
    const radar = isRadarUrl(request.url);
    let normalised = normaliseError(error, {
      binary: Boolean(/** @type {any} */ (request.routeOptions?.config)?.binaryBody),
    });
    // Radar routes (Phase 18, ADR 0070): a validation error names no field and quotes no value.
    if (radar && normalised instanceof AppError && normalised.code === 'VALIDATION_FAILED') {
      // (Its message is fixed text; only `details` carries zod's field names and input.)
      normalised = new AppError('VALIDATION_FAILED', { message: normalised.message });
    }
    const requestId = getContext().requestId ?? request.id;
    const { status, body } = toErrorResponse(normalised, requestId);
    if (status >= 500) {
      // On a Radar route the error's message is never logged or reported (it may quote the input).
      const safe = radar ? radarSafeError(error) : error;
      request.log.error({ err: safe }, 'request failed');
      report(safe);
    } else {
      request.log.info({ code: body.error.code, status }, 'request rejected');
    }
    reply.code(status).type('application/json').send(body);
  };
}

/**
 * Fastify not-found handler with the standard envelope.
 * @param {import('fastify').FastifyRequest} request
 * @param {import('fastify').FastifyReply} reply
 */
export function notFoundHandler(request, reply) {
  const { body } = toErrorResponse(new AppError('NOT_FOUND'), request.id);
  reply.code(404).type('application/json').send(body);
}
