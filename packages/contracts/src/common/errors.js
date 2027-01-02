// @ts-check
import { z } from 'zod';

/**
 * Every stable error code with its HTTP status. Codes are additive: never rename or remove one.
 * Socket acks use the same codes inside `{ ok: false, error }`.
 */
export const ERROR_STATUS = Object.freeze({
  // Generic
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  IDEMPOTENCY_KEY_REUSED: 422,
  APP_VERSION_UNSUPPORTED: 426,
  RATE_LIMITED: 429,
  FEATURE_DISABLED: 403,
  INTERNAL: 500,
  TEMPORARILY_UNAVAILABLE: 503,
  // Identity
  CAPTCHA_FAILED: 400,
  EMAIL_DOMAIN_NOT_ALLOWED: 422,
  OTP_INVALID: 400,
  OTP_EXPIRED: 400,
  OTP_ATTEMPTS_EXHAUSTED: 429,
  SIGNUP_DETAILS_REQUIRED: 422,
  UNDERAGE: 422,
  REFRESH_TOKEN_INVALID: 401,
  REFRESH_TOKEN_REUSED: 401,
  ACCOUNT_BANNED: 403,
  ACCOUNT_PENDING_REVIEW: 403,
  INVITE_CODE_REQUIRED: 422,
  INVITE_CODE_INVALID: 422,
  // Phase 15A
  SIGNED_IN_ELSEWHERE: 401,
  SECURITY_LINK_INVALID: 400,
  GRAD_YEAR_ALREADY_SET: 409,
  PHONE_IN_USE: 409,
  FACE_CHECK_FAILED: 422,
  FACE_CHECK_LIMIT: 429,
  // Phase 32 (ADR 0145): FACE_DAILY_CAP, the service-wide daily limit, was reached (fails closed).
  FACE_CHECKS_PAUSED: 503,
  VERIFICATION_STEP_MISSING: 409,
  APPEAL_EXISTS: 409,
  LAWFUL_APPROVERS_UNAVAILABLE: 409,
  BAN_EVASION_OVERRIDE_REQUIRED: 409,
  // Phase 30: phone + face sign-up (ADRs 0138, 0139)
  SIGNUP_TICKET_INVALID: 400,
  STUDENT_VERIFICATION_REQUIRED: 403,
  // Phase 15B: club feed
  CLUB_ACCESS_REQUIRED: 403,
  CLUB_REQUEST_OPEN: 409,
  CLUB_WRONG_COLLEGE: 403,
  CLUB_POSTERS_FULL: 409,
  CLUB_DAILY_LIMIT: 429,
  LINK_NOT_ALLOWED: 422,
  POST_NOT_EDITABLE: 409,
  // Profiles and media
  UNKNOWN_SECTION_TYPE: 404,
  PROFILE_INCOMPLETE: 409,
  // Phase 16: Profile v2
  PROFILE_TEXT_REJECTED: 422,
  ONBOARDING_INCOMPLETE: 409,
  // Phase 24: discovery settings (ADRs 0113, 0115)
  DISCOVERY_CLUSTER_UNAVAILABLE: 409,
  DISCOVERY_FILTER_LOCKED: 409,
  COLLEGE_FILTER_NOT_AVAILABLE: 409,
  // Phase 34: Free now and Meet here need the account's campus (the campus picker sets it).
  CAMPUS_REQUIRED: 409,
  UNSUPPORTED_MEDIA_TYPE: 415,
  FILE_TOO_LARGE: 413,
  PHOTO_LIMIT_REACHED: 409,
  UPLOAD_NOT_UPLOADED: 409,
  // Upload fix (ADR 0146): the photo could not be stored (storage down or not set up).
  STORAGE_UNAVAILABLE: 503,
  // Matching and safety
  NOT_SERVED: 409,
  NOT_MATCHED: 403,
  BLOCKED: 403,
  // Chat
  CONVERSATION_CLOSED: 409,
  NOT_A_MEMBER: 403,
  MESSAGE_REJECTED: 422,
  // Phase 18: Radar
  FEATURE_RESTRICTED: 403,
  CONSENT_REQUIRED: 403,
  RADAR_HIDDEN: 403,
  RADAR_NOT_ACTIVE: 409,
  RADAR_VISIBILITY_REQUIRED: 409,
  RADAR_ACCURACY_TOO_LOW: 422,
  // Phase 19: Gossip
  GOSSIP_ACCOUNT_TOO_NEW: 403,
  GOSSIP_COOLDOWN: 429,
  GOSSIP_DAILY_LIMIT: 429,
  // Phase 20: private / public profiles
  PROFILE_PRIVACY_NO_COVER: 422,
  PROFILE_PRIVACY_UNAVAILABLE: 403,
  // Phase 23: Events
  EVENT_HOST_REQUIRED: 403,
  EVENT_HOST_INELIGIBLE: 409,
  EVENT_TEXT_REJECTED: 422,
  EVENT_NOT_EDITABLE: 409,
  ADDRESS_NOT_AVAILABLE: 409,
  // Admin
  MFA_REQUIRED: 401,
  IP_NOT_ALLOWED: 403,
});

/** @typedef {keyof typeof ERROR_STATUS} AppErrorCodeName */

export const AppErrorCode = z.enum(
  /** @type {[AppErrorCodeName, ...AppErrorCodeName[]]} */ (Object.keys(ERROR_STATUS)),
);

/** The body inside the error envelope; also the `error` of a failed socket ack. */
export const ErrorBody = z.strictObject({
  code: AppErrorCode,
  message: z.string().min(1).max(500).describe('Human-readable; never contains PII.'),
  details: z
    .record(z.string(), z.unknown())
    .optional()
    .describe('Machine-readable extras, for example the failing field paths.'),
  requestId: z.string().min(1).max(100),
});

/** `{ error: { code, message, details?, requestId } }`, returned for every non-2xx response. */
export const ErrorEnvelope = z.strictObject({ error: ErrorBody });

/**
 * A failure with a stable error code, thrown by use cases and mapped to the error envelope by
 * the platform. Pure (no dependencies), so application layers can throw it without importing
 * the platform. The HTTP status always comes from ERROR_STATUS.
 */
export class ServiceError extends Error {
  /**
   * @param {AppErrorCodeName} code
   * @param {{ message?: string, details?: Record<string, unknown>, cause?: unknown }} [options]
   */
  constructor(code, options = {}) {
    super(options.message ?? code, { cause: options.cause });
    this.name = 'ServiceError';
    this.code = code;
    this.details = options.details;
  }
}
