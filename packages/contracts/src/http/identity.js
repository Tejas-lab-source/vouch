// @ts-check
import { z } from 'zod';
import { Platform } from '../common/codes.js';
import { CollegeId, IsoDate, PublicUserId, Timestamp, Uuidv7 } from '../common/ids.js';
import { defineEndpoint, EmptyBody } from './endpoint.js';

const Email = z.email().max(254).describe('College email address; never stored in clear.');
const OtpCode = z
  .string()
  .regex(/^\d{6}$/)
  .describe('6-digit code from the email; valid 10 minutes, 5 attempts.');

/**
 * Where the refresh token travels. `body`: returned in the JSON body (mobile).
 * `cookie`: set as an httpOnly cookie named `vouch_refresh` with `Secure`,
 * `SameSite=Strict` and `Path=/v1/auth/refresh`, and omitted from the body (web).
 * Finalised by the Phase 5 token-strategy ADR.
 */
const PhoneInput = z
  .string()
  .min(6)
  .max(20)
  .describe('An Indian mobile number; +91, 0 or no prefix, spaces and dashes allowed.');

const TokenTransport = z.enum(['body', 'cookie']).default('body');

const Consent = z.strictObject({
  noticeVersion: z
    .string()
    .min(1)
    .max(40)
    .describe('Version of the privacy notice the user accepted.'),
  purposes: z
    .array(z.string().regex(/^[a-z][a-z_]{0,39}$/))
    .min(1)
    .max(20),
});

/** Sign-up details, needed only when the email has no account yet. */
const SignupDetails = z.strictObject({
  firstName: z
    .string()
    .trim()
    .min(1)
    .max(50)
    .optional()
    .describe(
      'Phase 24 (ADR 0119): the first name shown on the profile, asked at sign-up. Optional so ' +
        'older clients keep working; the profile then asks for it.',
    ),
  birthDate: IsoDate.describe('Must make the user at least 18 today; otherwise UNDERAGE.'),
  gradYear: z.int().min(2000).max(2100).optional(),
  consent: Consent,
  biometricConsent: z
    .literal(true)
    .optional()
    .describe(
      'Phase 15A (ADR 0032): required for a Path 2 (ID-card) sign-up. Separate, explicit consent ' +
        'to the live face check and its face template.',
    ),
  collegeId: CollegeId.optional().describe(
    'Required for an ID-card sign-up (any email); ignored for a college email.',
  ),
  signupTicket: z
    .string()
    .regex(/^[A-Za-z0-9_-]{43}$/)
    .optional()
    .describe(
      'Phase 30 (ADR 0138): the single-use ticket from `verifySignupPhone`, required for a face ' +
        'sign-up (`verification: face`). Consumed only when the account is created; ignored for ' +
        'existing accounts and college emails (their phone is never attached).',
    ),
  signupDeviceId: z
    .uuid()
    .optional()
    .describe('Phase 30: the `deviceId` the phone was verified with; the ticket is bound to it.'),
  inviteCode: z
    .string()
    .min(16)
    .max(24)
    .regex(/^[A-Za-z0-9 -]+$/)
    .optional()
    .describe(
      'Phase 15. Required when the college is invite-only (INVITE_CODE_REQUIRED); checked ' +
        'before the code is used up, so the client retries with the same OTP. Case and ' +
        'hyphens do not matter.',
    ),
});

/**
 * How the student proves enrolment. `id_card` (Phase 10) accepts any email; the account stays
 * `pending_review` until staff approve a student ID and a selfie.
 */
const VerificationMethod = z
  .enum(['college_email', 'id_card', 'face'])
  .describe(
    'Omitted means college_email. Phase 30 (ADR 0139): `face` is the phone + face sign-up for ' +
      'people without a college email (any email, a verified phone, a live face check).',
  );

const DeviceInfo = z.strictObject({
  platform: Platform,
  appVersion: z.string().max(40).optional(),
  installId: z
    .uuid()
    .optional()
    .describe(
      'Phase 15A: a random id the app keeps for its installation. Only a hash is stored, to ' +
        'tell a new device from a known one (login alerts). Omitted: treated as a new device.',
    ),
});

/** Access token plus (in `body` transport) the rotated refresh token. */
const TokenPair = z.strictObject({
  accessToken: z.string().min(1).describe('EdDSA JWT, 15 minutes.'),
  accessTokenExpiresAt: Timestamp,
  refreshToken: z.string().min(1).optional().describe('Present only with tokenTransport `body`.'),
  refreshTokenExpiresAt: Timestamp.describe('30 days; rotated on every use.'),
});

export const requestOtp = defineEndpoint({
  id: 'requestOtp',
  module: 'identity',
  method: 'POST',
  path: '/v1/auth/otp',
  auth: 'public',
  summary: 'Send a sign-in code to a college email.',
  description:
    'Always answers `{ sent: true }` for an allowed domain, whether or not an account exists, ' +
    'so the endpoint cannot be used to discover accounts. Rate-limited per email, IP and device.',
  body: z.strictObject({
    email: Email,
    turnstileToken: z.string().min(1).max(2048),
    deviceId: z
      .uuid()
      .optional()
      .describe('Client-generated install id, for per-device rate limits.'),
    verification: VerificationMethod.optional(),
  }),
  response: { status: 200, schema: z.strictObject({ sent: z.literal(true) }) },
  errors: [
    'CAPTCHA_FAILED',
    'EMAIL_DOMAIN_NOT_ALLOWED',
    'FEATURE_DISABLED',
    'TEMPORARILY_UNAVAILABLE',
  ],
});

/**
 * Phase 33, Stage 6 (`launch.waitlist.v1`): leave an email address for a college that is not on
 * Vouch yet. Email only, with consent; marketing only if ticked.
 */
export const joinWaitlist = defineEndpoint({
  id: 'joinWaitlist',
  module: 'identity',
  method: 'POST',
  path: '/v1/waitlist',
  auth: 'public',
  summary: 'Join the waitlist for a college that is not open yet (email only, with consent).',
  description:
    'Answers the same whether or not the address was already on the list, and for a college that ' +
    'is already open (nothing is stored then). `removeCode` deletes the entry with ' +
    '`POST /v1/waitlist/remove`. Entries are deleted after 365 days, or when the address signs ' +
    'up. Rate-limited per address and per IP; needs a CAPTCHA.',
  body: z.strictObject({
    email: Email,
    turnstileToken: z.string().min(1).max(2048),
    consent: z.literal(true).describe('The person agreed to be emailed when their college opens.'),
    marketing: z.boolean().optional().describe('Other news from Vouch too. Default false.'),
  }),
  response: {
    status: 200,
    schema: z.strictObject({ joined: z.literal(true), removeCode: z.string().min(16).max(64) }),
  },
  errors: ['CAPTCHA_FAILED', 'FEATURE_DISABLED', 'RATE_LIMITED', 'TEMPORARILY_UNAVAILABLE'],
});

export const leaveWaitlist = defineEndpoint({
  id: 'leaveWaitlist',
  module: 'identity',
  method: 'POST',
  path: '/v1/waitlist/remove',
  auth: 'public',
  summary: 'Delete a waitlist entry with its removal code. Works while the waitlist is off too.',
  body: z.strictObject({ email: Email, removeCode: z.string().min(16).max(64) }),
  response: { status: 200, schema: z.strictObject({ removed: z.literal(true) }) },
  errors: ['RATE_LIMITED', 'TEMPORARILY_UNAVAILABLE'],
});

/**
 * Phase 30 (ADR 0138): verify a phone number before an account exists (face sign-up, step 1).
 * Always answers `{ sent: true }` for a valid Indian mobile number: registered, banned and new
 * numbers get the same answer, the same timing and the same SMS.
 */
export const requestSignupPhoneOtp = defineEndpoint({
  id: 'requestSignupPhoneOtp',
  module: 'identity',
  method: 'POST',
  path: '/v1/auth/signup/phone/otp',
  auth: 'public',
  summary: 'Phase 30: send an SMS code to a phone number before signing up (face sign-up).',
  description:
    'Turnstile, plus limits per number, IP and device and the daily SMS cap, all failing closed. ' +
    'Never reveals whether the number is registered or banned; that is told only after a ' +
    'correct code (`verifySignupPhone`). FEATURE_DISABLED while face sign-up is unavailable.',
  body: z.strictObject({
    phone: PhoneInput,
    turnstileToken: z.string().min(1).max(2048),
    deviceId: z.uuid().describe('Client-generated install id; the sign-up ticket is bound to it.'),
  }),
  response: { status: 200, schema: z.strictObject({ sent: z.literal(true) }) },
  errors: [
    'VALIDATION_FAILED',
    'CAPTCHA_FAILED',
    'RATE_LIMITED',
    'FEATURE_DISABLED',
    'TEMPORARILY_UNAVAILABLE',
  ],
});

/**
 * Phase 30 (ADR 0138): confirm the SMS code; returns a single-use sign-up ticket (only its hash
 * is stored, with the number sealed) that the email step then consumes.
 */
export const verifySignupPhone = defineEndpoint({
  id: 'verifySignupPhone',
  module: 'identity',
  method: 'POST',
  path: '/v1/auth/signup/phone/verify',
  auth: 'public',
  summary: 'Phase 30: confirm the SMS code and get a sign-up ticket for the email step.',
  description:
    'Only after a correct code: PHONE_IN_USE (sign in with your email instead) or ' +
    'ACCOUNT_BANNED. The ticket expires after SIGNUP_TICKET_TTL_MINUTES (30) and works once.',
  body: z.strictObject({ phone: PhoneInput, code: OtpCode, deviceId: z.uuid() }),
  response: {
    status: 200,
    schema: z.strictObject({
      signupTicket: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
      expiresAt: Timestamp,
      phone: z.string().max(30).describe('Masked, for example "+91 ••••• •3210".'),
    }),
  },
  errors: [
    'OTP_INVALID',
    'OTP_EXPIRED',
    'OTP_ATTEMPTS_EXHAUSTED',
    'PHONE_IN_USE',
    'ACCOUNT_BANNED',
    'VALIDATION_FAILED',
    'RATE_LIMITED',
    'FEATURE_DISABLED',
    'TEMPORARILY_UNAVAILABLE',
  ],
});

export const verifyOtp = defineEndpoint({
  id: 'verifyOtp',
  module: 'identity',
  method: 'POST',
  path: '/v1/auth/verify',
  auth: 'public',
  summary: 'Verify the code and sign in, creating the account when needed.',
  description:
    'When the email has no account and `signup` is missing, the response is ' +
    '`SIGNUP_DETAILS_REQUIRED` (only after a correct code, so only the email owner learns it). ' +
    'In that case the code is NOT consumed and does NOT count as a failed attempt: the client ' +
    'calls verify again with the same code plus `signup` until the code expires. ' +
    '`signup` is ignored for existing accounts.',
  body: z.strictObject({
    email: Email,
    code: OtpCode,
    device: DeviceInfo,
    tokenTransport: TokenTransport,
    signup: SignupDetails.optional(),
    verification: VerificationMethod.optional(),
  }),
  response: {
    status: 200,
    schema: z.strictObject({
      tokens: TokenPair,
      user: z.strictObject({
        userId: PublicUserId,
        status: z.enum(['pending', 'pending_review', 'active']),
        newUser: z.boolean(),
      }),
    }),
  },
  errors: [
    'OTP_INVALID',
    'OTP_EXPIRED',
    'OTP_ATTEMPTS_EXHAUSTED',
    'SIGNUP_DETAILS_REQUIRED',
    'UNDERAGE',
    'ACCOUNT_BANNED',
    'FORBIDDEN',
    'TEMPORARILY_UNAVAILABLE',
    'INVITE_CODE_REQUIRED',
    'INVITE_CODE_INVALID',
    'SIGNUP_TICKET_INVALID',
    'FEATURE_DISABLED',
    'VALIDATION_FAILED',
  ],
});

export const refreshTokens = defineEndpoint({
  id: 'refreshTokens',
  module: 'identity',
  method: 'POST',
  path: '/v1/auth/refresh',
  auth: 'public',
  summary: 'Rotate the refresh token and issue a new access token.',
  description:
    'The refresh token comes from the body (mobile) or the `vouch_refresh` httpOnly cookie ' +
    '(web; `Secure`, `SameSite=Strict`, `Path=/v1/auth/refresh`). Reusing a rotated token ' +
    'revokes the whole token family and returns REFRESH_TOKEN_REUSED.',
  body: z.strictObject({
    refreshToken: z.string().min(1).optional().describe('Omit when the cookie carries it.'),
    tokenTransport: TokenTransport,
  }),
  response: { status: 200, schema: z.strictObject({ tokens: TokenPair }) },
  errors: [
    'REFRESH_TOKEN_INVALID',
    'REFRESH_TOKEN_REUSED',
    'ACCOUNT_BANNED',
    'TEMPORARILY_UNAVAILABLE',
    'SIGNED_IN_ELSEWHERE',
  ],
});

export const deleteAccount = defineEndpoint({
  id: 'deleteAccount',
  module: 'identity',
  method: 'DELETE',
  path: '/v1/me',
  auth: 'user',
  summary: 'Delete the account: sign out everywhere and erase data within 30 days.',
  description: 'Idempotent: deleting an already-deleted account returns the same result.',
  response: {
    status: 202,
    schema: z.strictObject({ deleted: z.literal(true), erasureDueBy: Timestamp }),
  },
});

export const exportData = defineEndpoint({
  id: 'exportData',
  module: 'identity',
  method: 'GET',
  path: '/v1/me/export',
  auth: 'user',
  summary: 'Export the personal data every module holds about the user (DPDP access right).',
  description:
    'Each module contributes one entry under `data`, keyed by module name, through the ' +
    '`exports` manifest hook. Entry shapes are module-owned, so they are free-form here.',
  response: {
    status: 200,
    schema: z.strictObject({
      generatedAt: Timestamp,
      data: z.record(z.string().regex(/^[a-z]+$/), z.record(z.string(), z.unknown())),
    }),
  },
});

export const registerDevice = defineEndpoint({
  id: 'registerDevice',
  module: 'identity',
  method: 'POST',
  path: '/v1/devices',
  auth: 'user',
  summary: "Register or replace the current device's push token.",
  body: z.strictObject({
    pushToken: z.string().min(1).max(200).describe('Expo push token.'),
    platform: Platform,
  }),
  response: { status: 200, schema: z.strictObject({ registered: z.literal(true) }) },
});

export const logout = defineEndpoint({
  id: 'logout',
  module: 'identity',
  method: 'POST',
  path: '/v1/auth/logout',
  auth: 'user',
  summary: 'Sign out this device: revokes the current session and its refresh-token family.',
  description: 'Idempotent: logging out an already-revoked session returns the same result.',
  body: EmptyBody,
  response: { status: 200, schema: z.strictObject({ loggedOut: z.literal(true) }) },
});

/** A signed-in device, as the owner sees it. */
export const DeviceSummary = z.strictObject({
  id: Uuidv7.describe('Device id (UUIDv7); only ever shown to its owner.'),
  platform: Platform,
  appVersion: z.string().max(40).nullable(),
  createdAt: Timestamp,
  lastSeenAt: Timestamp,
  current: z.boolean().describe('True for the device making this request.'),
});

export const listDevices = defineEndpoint({
  id: 'listDevices',
  module: 'identity',
  method: 'GET',
  path: '/v1/me/devices',
  auth: 'user',
  summary: 'List the devices signed in to this account.',
  response: { status: 200, schema: z.strictObject({ items: z.array(DeviceSummary).max(50) }) },
});

export const revokeDevice = defineEndpoint({
  id: 'revokeDevice',
  module: 'identity',
  method: 'DELETE',
  path: '/v1/me/devices/{id}',
  auth: 'user',
  summary: 'Sign out one device remotely: revokes its sessions and push token.',
  description: 'Idempotent: revoking an already-revoked device returns the same result.',
  params: z.strictObject({ id: Uuidv7 }),
  response: { status: 200, schema: z.strictObject({ revoked: z.literal(true) }) },
  errors: ['NOT_FOUND'],
});

export const securityNotMe = defineEndpoint({
  id: 'securityNotMe',
  module: 'identity',
  method: 'POST',
  path: '/v1/auth/security/not-me',
  auth: 'public',
  summary:
    '"This wasn’t me" from a login alert: signs out everywhere and asks for re-verification.',
  description:
    'Phase 15A (ADR 0031). The token is the single-use link from the new-device email ' +
    '(24 hours). Every session of the account is revoked; the next sign-in must verify again. ' +
    'The response never says whose account it was.',
  body: z.strictObject({ token: z.string().min(20).max(100) }),
  response: { status: 200, schema: z.strictObject({ signedOut: z.literal(true) }) },
  errors: ['SECURITY_LINK_INVALID', 'RATE_LIMITED'],
});

const GradYear = z.int().min(2000).max(2100);

export const setGradYear = defineEndpoint({
  id: 'setGradYear',
  module: 'identity',
  method: 'POST',
  path: '/v1/me/grad-year',
  auth: 'user',
  summary: 'Phase 15A: give the graduation year (older accounts are asked once).',
  description:
    'Only when none is set yet (GRAD_YEAR_ALREADY_SET otherwise); a later year comes through ' +
    're-verification. A year already past graduation day starts the re-verification at once.',
  body: z.strictObject({ gradYear: GradYear }),
  response: {
    status: 200,
    schema: z.strictObject({ gradYear: GradYear, status: z.enum(['ok', 'due_soon', 'lapsed']) }),
  },
  errors: ['GRAD_YEAR_ALREADY_SET', 'VALIDATION_FAILED'],
});

export const requestReverifyOtp = defineEndpoint({
  id: 'requestReverifyOtp',
  module: 'identity',
  method: 'POST',
  path: '/v1/me/reverify/otp',
  auth: 'user',
  summary: 'Phase 15A: send a code to a college email to confirm you are still a student.',
  description:
    'The address must belong to the account’s own college (EMAIL_DOMAIN_NOT_ALLOWED). It may ' +
    'be the same address as before. Rate-limited like sign-in codes.',
  body: z.strictObject({ email: Email }),
  response: { status: 200, schema: z.strictObject({ sent: z.literal(true) }) },
  errors: ['EMAIL_DOMAIN_NOT_ALLOWED', 'RATE_LIMITED', 'TEMPORARILY_UNAVAILABLE'],
});

export const reverify = defineEndpoint({
  id: 'reverify',
  module: 'identity',
  method: 'POST',
  path: '/v1/me/reverify',
  auth: 'user',
  summary: 'Phase 15A: confirm the college-email code and the new graduation year.',
  description:
    'The profile comes back when it was hidden for graduation. The year must be this year or ' +
    'later.',
  body: z.strictObject({ email: Email, code: OtpCode, gradYear: GradYear }),
  response: {
    status: 200,
    schema: z.strictObject({ gradYear: GradYear, status: z.literal('ok') }),
  },
  errors: [
    'OTP_INVALID',
    'OTP_EXPIRED',
    'OTP_ATTEMPTS_EXHAUSTED',
    'EMAIL_DOMAIN_NOT_ALLOWED',
    'VALIDATION_FAILED',
    'TEMPORARILY_UNAVAILABLE',
  ],
});

export const requestPhoneOtp = defineEndpoint({
  id: 'requestPhoneOtp',
  module: 'identity',
  method: 'POST',
  path: '/v1/auth/phone/otp',
  auth: 'user',
  summary: 'Phase 15A (Path 2): send a code by SMS to confirm a phone number.',
  description:
    'Only for ID-card (Path 2) accounts. One account per number (PHONE_IN_USE). Rate-limited ' +
    'per number and per account; a daily cap on all SMS fails closed (TEMPORARILY_UNAVAILABLE).',
  body: z.strictObject({ phone: PhoneInput }),
  response: { status: 200, schema: z.strictObject({ sent: z.literal(true) }) },
  errors: [
    'VALIDATION_FAILED',
    'PHONE_IN_USE',
    'FORBIDDEN',
    'RATE_LIMITED',
    'ACCOUNT_BANNED',
    'TEMPORARILY_UNAVAILABLE',
    'FEATURE_DISABLED',
  ],
});

export const verifyPhone = defineEndpoint({
  id: 'verifyPhone',
  module: 'identity',
  method: 'POST',
  path: '/v1/auth/phone/verify',
  auth: 'user',
  summary: 'Phase 15A (Path 2): confirm the SMS code. The number is stored encrypted.',
  body: z.strictObject({ phone: PhoneInput, code: OtpCode }),
  response: {
    status: 200,
    schema: z.strictObject({
      phoneVerified: z.literal(true),
      phone: z.string().max(30).describe('Masked, for example "+91 ••••• •3210".'),
    }),
  },
  errors: [
    'OTP_INVALID',
    'OTP_EXPIRED',
    'OTP_ATTEMPTS_EXHAUSTED',
    'PHONE_IN_USE',
    'VALIDATION_FAILED',
    'TEMPORARILY_UNAVAILABLE',
  ],
});

export const giveBiometricConsent = defineEndpoint({
  id: 'giveBiometricConsent',
  module: 'identity',
  method: 'POST',
  path: '/v1/me/consents/biometric',
  auth: 'user',
  summary: 'Phase 15A: agree to the short live face check (biometric consent).',
  description:
    'Needed before a face check a moderator asked for (ADR 0035); Path 2 sign-ups give it at ' +
    'sign-up. `noticeVersion` must be the current privacy notice (VALIDATION_FAILED). Giving it ' +
    'again changes nothing.',
  body: z.strictObject({ noticeVersion: z.string().min(1).max(40) }),
  response: { status: 200, schema: z.strictObject({ biometricConsent: z.literal(true) }) },
  errors: ['VALIDATION_FAILED'],
});

export const getStudentStatus = defineEndpoint({
  id: 'getStudentStatus',
  module: 'identity',
  method: 'GET',
  path: '/v1/me/student-status',
  auth: 'user',
  summary: 'Phase 30: whether this account can use the student-only features.',
  description:
    'Clubs and the feed, the College Hub, events, gossip, Radar and People Search need a ' +
    'verified student (a college email or an approved student ID). A face-verified account ' +
    'gets `upload_student_id`. Looked up on the server: a token is never trusted for this.',
  response: {
    status: 200,
    schema: z.strictObject({
      studentVerified: z.boolean(),
      verificationMethod: VerificationMethod,
      action: z.enum(['upload_student_id']).nullable(),
    }),
  },
  errors: ['UNAUTHENTICATED'],
});

export const withdrawBiometricConsent = defineEndpoint({
  id: 'withdrawBiometricConsent',
  module: 'identity',
  method: 'DELETE',
  path: '/v1/me/consents/biometric',
  auth: 'user',
  summary: 'Phase 15A: withdraw the biometric consent (the face check).',
  description:
    'The face template, reference photo and face checks are deleted (unless a legal hold ' +
    'applies). A student-ID account goes back to pending review and is signed out everywhere ' +
    '(`reverify`): it signs in again and verifies again. The app warns before calling this.',
  response: {
    status: 200,
    schema: z.strictObject({ biometricConsent: z.literal(false), reverify: z.boolean() }),
  },
  errors: ['UNAUTHENTICATED'],
});

export const giveRadarConsent = defineEndpoint({
  id: 'giveRadarConsent',
  module: 'identity',
  method: 'POST',
  path: '/v1/me/consents/radar',
  auth: 'user',
  summary: 'Phase 18: agree to Vouch Radar (location while Radar is on).',
  description:
    'A separate, recorded consent (ADR 0070). `textVersion` must be the current Radar consent ' +
    'text (VALIDATION_FAILED otherwise); it is stored with the consent. Giving it again changes ' +
    'nothing.',
  body: z.strictObject({ textVersion: z.string().min(1).max(40) }),
  response: {
    status: 200,
    schema: z.strictObject({ radarConsent: z.literal(true), textVersion: z.string().max(40) }),
  },
  errors: ['VALIDATION_FAILED'],
});

export const withdrawRadarConsent = defineEndpoint({
  id: 'withdrawRadarConsent',
  module: 'identity',
  method: 'DELETE',
  path: '/v1/me/consents/radar',
  auth: 'user',
  summary: 'Phase 18: withdraw the Radar consent.',
  description:
    'Radar goes off and its data is deleted at once: the live session, the private zones and ' +
    'the Radar settings (ADR 0070). Idempotent.',
  response: { status: 200, schema: z.strictObject({ radarConsent: z.literal(false) }) },
  errors: ['UNAUTHENTICATED'],
});

export const giveGossipConsent = defineEndpoint({
  id: 'giveGossipConsent',
  module: 'identity',
  method: 'POST',
  path: '/v1/me/consents/gossip',
  auth: 'user',
  summary: 'Phase 19: agree to Gossip (anonymous to students, not anonymous to Vouch).',
  description:
    'A separate, recorded consent (ADR 0072). `textVersion` must be the current Gossip consent ' +
    'text (VALIDATION_FAILED otherwise). Giving it again changes nothing. The privacy notice ' +
    'version is not changed by it.',
  body: z.strictObject({ textVersion: z.string().min(1).max(40) }),
  response: {
    status: 200,
    schema: z.strictObject({ gossipConsent: z.literal(true), textVersion: z.string().max(40) }),
  },
  errors: ['VALIDATION_FAILED'],
});

export const withdrawGossipConsent = defineEndpoint({
  id: 'withdrawGossipConsent',
  module: 'identity',
  method: 'DELETE',
  path: '/v1/me/consents/gossip',
  auth: 'user',
  summary: 'Phase 19: withdraw the Gossip consent.',
  description:
    'Your Gossip posts, reactions and settings are deleted (posts under a legal hold are kept ' +
    'as the law requires). Idempotent.',
  response: { status: 200, schema: z.strictObject({ gossipConsent: z.literal(false) }) },
  errors: ['UNAUTHENTICATED'],
});

/** Phase 15B (owner decision D10): whether I agreed to the current privacy notice. */
const NoticeConsent = z.strictObject({
  current: z.string().max(40).describe('The current privacy notice version.'),
  accepted: z.string().max(40).nullable().describe('The latest version I agreed to.'),
  needed: z.boolean().describe('True when the app must show the notice and ask again.'),
});

export const getNoticeConsent = defineEndpoint({
  id: 'getNoticeConsent',
  module: 'identity',
  method: 'GET',
  path: '/v1/me/consents/notice',
  auth: 'user',
  summary: 'Phase 15B: whether I must agree to a new privacy notice (asked at the next sign-in).',
  response: { status: 200, schema: NoticeConsent },
});

export const acceptNotice = defineEndpoint({
  id: 'acceptNotice',
  module: 'identity',
  method: 'POST',
  path: '/v1/me/consents/notice',
  auth: 'user',
  summary: 'Phase 15B: agree to the current privacy notice (recorded with its version).',
  description:
    '`noticeVersion` must be the current one (VALIDATION_FAILED). Again changes nothing.',
  body: z.strictObject({ noticeVersion: z.string().min(1).max(40) }),
  response: { status: 200, schema: NoticeConsent },
  errors: ['VALIDATION_FAILED'],
});

export const identityEndpoints = [
  joinWaitlist,
  leaveWaitlist,
  getNoticeConsent,
  acceptNotice,
  withdrawBiometricConsent,
  getStudentStatus,
  giveBiometricConsent,
  giveRadarConsent,
  withdrawRadarConsent,
  giveGossipConsent,
  withdrawGossipConsent,
  requestPhoneOtp,
  verifyPhone,
  setGradYear,
  requestReverifyOtp,
  reverify,
  securityNotMe,
  requestOtp,
  verifyOtp,
  requestSignupPhoneOtp,
  verifySignupPhone,
  refreshTokens,
  deleteAccount,
  exportData,
  registerDevice,
  logout,
  listDevices,
  revokeDevice,
];
