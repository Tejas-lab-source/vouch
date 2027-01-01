// @ts-check
import { makeBiometricConsent } from '../application/biometric.js';
import { makeRadarConsent } from '../application/radar-consent.js';
import { makeCampus } from '../application/campus.js';
import { makeGossipConsent } from '../application/gossip-consent.js';
import { makeAccountUseCases } from '../application/account.js';
import { makeDeviceUseCases } from '../application/devices.js';
import { makeRefresh } from '../application/refresh.js';
import { makeRequestOtp } from '../application/request-otp.js';
import { makeWaitlist } from '../application/waitlist.js';
import { makeSecurityNotMe } from '../application/security.js';
import { makeGraduation } from '../application/graduation.js';
import { makePhoneVerification } from '../application/phone.js';
import { makeSignupPhone } from '../application/signup-phone.js';
import { makeUserQueries } from '../application/users.js';
import { makeVerifyOtp } from '../application/verify-otp.js';
import { createDevCaptchaVerifier, createTurnstileVerifier } from './captcha/turnstile.js';
import { INVITE_ONLY_FLAG } from '../domain/invite.js';
import { createPiiCrypto } from '../../../platform/pii-crypto.js';
import { createIdentityCrypto } from './crypto/node-crypto.js';
import { createConsoleEmailProvider } from './email/console.js';
import { createResendEmailProvider } from './email/resend.js';
import { createConsoleSms } from './sms/console.js';
import { createOffSms } from './sms/off.js';
import { createMsg91Sms } from './sms/msg91.js';
import { createIdentityStores } from './pg/stores.js';
import { createOtpStore } from './redis/otp-store.js';
import { createSignupTicketStore } from './redis/signup-ticket-store.js';
import { createRevocations } from './revocations/announce.js';
import { createTokenIssuer } from './tokens/jose-issuer.js';

/**
 * @typedef {object} IdentityOverrides  Test seams: replace external providers.
 * @property {import('../ports.js').EmailProvider} [email]
 * @property {import('../ports.js').CaptchaVerifier} [captcha]
 * @property {import('../ports.js').Revocations} [revocations]
 * @property {import('../ports.js').SmsSender} [sms]
 */

/**
 * Chooses the email provider from config (Resend in production; console in development).
 * @param {import('../../../platform/config.js').Config} config
 * @param {import('pino').Logger} logger
 */
function emailProvider(config, logger) {
  if (config.EMAIL_PROVIDER === 'resend') {
    return createResendEmailProvider({
      apiKey: String(config.RESEND_API_KEY),
      from: String(config.EMAIL_FROM),
    });
  }
  if (config.EMAIL_PROVIDER === 'console') return createConsoleEmailProvider({ logger });
  throw new Error(`EMAIL_PROVIDER ${config.EMAIL_PROVIDER} is not supported by identity`);
}

/**
 * Chooses the SMS sender (ADR 0039): MSG91 with the owner's keys, the console otherwise.
 * Production refuses `dev` (env contract).
 * @param {import('../../../platform/config.js').Config} config
 * @param {import('pino').Logger} logger
 */
function smsSender(config, logger) {
  if (config.SMS_PROVIDER === 'msg91') {
    return createMsg91Sms({
      authKey: String(config.MSG91_AUTH_KEY),
      templateId: String(config.MSG91_TEMPLATE_ID),
      entityId: String(config.DLT_ENTITY_ID),
      ...(config.SMS_SENDER_ID ? { senderId: config.SMS_SENDER_ID } : {}),
      ...(config.SMS_ENDPOINT ? { endpoint: config.SMS_ENDPOINT } : {}),
    });
  }
  if (config.SMS_PROVIDER === 'off') return createOffSms();
  return createConsoleSms({ logger });
}

/**
 * Builds the identity module's dependencies from the platform context.
 * @param {any} ctx  Registry context: platform services, `exporters`, optional `overrides.identity`.
 * @returns {Promise<import('../ports.js').IdentityDeps>}
 */
export async function buildIdentityDeps(ctx) {
  const { config, logger, db, redis, clock } = ctx;
  /** @type {IdentityOverrides} */
  const overrides = ctx.overrides?.identity ?? {};
  return {
    useCase: ctx.useCase,
    uow: ctx.unitOfWork('identity', createIdentityStores),
    read: (fn) => db.read('identity', (/** @type {any} */ tx) => fn(createIdentityStores(tx))),
    otpStore: createOtpStore({ redis: redis.command }),
    // Phase 30 (ADR 0138): phone-first sign-up tickets and the combined availability check.
    signupTickets: createSignupTicketStore({ redis: redis.command }),
    signupTicketTtlMs: (config.SIGNUP_TICKET_TTL_MINUTES ?? 30) * 60_000,
    faceSignup: ctx.faceSignup,
    colleges: {
      all: () =>
        db.read(
          'identity',
          (/** @type {any} */ tx) =>
            tx`SELECT id, cluster_id, email_domains, name, short_name FROM platform.colleges_v`,
        ),
    },
    crypto: createIdentityCrypto({
      emailHmacSecret: config.EMAIL_HMAC_SECRET,
      phoneHmacSecret: config.PHONE_HMAC_SECRET,
    }),
    sms: overrides.sms ?? smsSender(config, logger),
    // Phase 15A: the SMS-cap gauge (Grafana alert).
    metrics: ctx.metrics,
    tokens: await createTokenIssuer({
      keys: config.jwtKeys,
      activeKid: config.JWT_ACTIVE_KID,
      clock,
    }),
    email: overrides.email ?? emailProvider(config, logger),
    captcha:
      overrides.captcha ??
      (config.CAPTCHA_PROVIDER === 'turnstile'
        ? createTurnstileVerifier({ secret: String(config.TURNSTILE_SECRET_KEY) })
        : createDevCaptchaVerifier()),
    rateLimiter: ctx.rateLimiter,
    limits: {
      otpEmail15m: config.RATE_LIMIT_OTP_EMAIL_15M,
      otpEmailDay: config.RATE_LIMIT_OTP_EMAIL_DAY,
      otpIpHour: config.RATE_LIMIT_OTP_IP_HOUR,
      otpDeviceHour: config.RATE_LIMIT_OTP_DEVICE_HOUR,
      verifyIp15m: config.RATE_LIMIT_VERIFY_IP_15M,
      refreshSessionHour: config.RATE_LIMIT_REFRESH_SESSION_HOUR,
      refreshReuseGraceMs: config.REFRESH_REUSE_GRACE_SECONDS * 1000,
      phoneOtpHour: config.RATE_LIMIT_PHONE_OTP_HOUR ?? 3,
      phoneOtpDay: config.RATE_LIMIT_PHONE_OTP_DAY ?? 6,
      smsDailyCap: config.SMS_DAILY_CAP ?? 2000,
      signupPhoneIpHour: config.RATE_LIMIT_SIGNUP_PHONE_IP_HOUR ?? 10,
      signupPhoneDeviceHour: config.RATE_LIMIT_SIGNUP_PHONE_DEVICE_HOUR ?? 5,
      faceSignupDeviceDay: config.RATE_LIMIT_FACE_SIGNUP_DEVICE_DAY ?? 3,
      faceSignupIpDay: config.RATE_LIMIT_FACE_SIGNUP_IP_DAY ?? 20,
    },
    clock,
    newId: ctx.newId,
    privacyNoticeVersion: config.PRIVACY_NOTICE_VERSION,
    idCardFallback: config.ID_CARD_FALLBACK,
    // Phase 26: College Hub (campus picker, change requests).
    collegeHubOn: async (subject) =>
      ctx.flags.isEnabledOr('college_hub.v1', subject, config.COLLEGE_HUB_ENABLED ?? false),
    inviteOnly: (collegeId) => ctx.flags.isEnabled(INVITE_ONLY_FLAG, { collegeId }),
    exporters: ctx.exporters,
    revocations:
      overrides.revocations ??
      createRevocations({ redis: redis.command, sockets: ctx.sockets ?? null, logger }),
    sessionsMax: config.SESSIONS_MAX ?? 1,
    appealTokenTtlMs: (config.APPEAL_TOKEN_TTL_MINUTES ?? 30) * 60_000,
    // Phase 15A (ADR 0036): contact data kept after deletion (lawyer to confirm the period).
    legalRetentionMs: (config.LEGAL_RETENTION_DAYS ?? 180) * 86_400_000,
    graduation: {
      date: config.GRADUATION_DATE ?? '07-01',
      reminderDays: config.GRADUATION_REMINDER_DAYS ?? 30,
      requireAtSignup: config.SIGNUP_REQUIRE_GRAD_YEAR ?? true,
    },
    logger,
    pii: createPiiCrypto({
      keyId: config.PII_KEY_ID ?? 'k1',
      key: config.PII_ENCRYPTION_KEY,
      retired: config.PII_RETIRED_KEYS ?? [],
    }),
    loginAlerts: {
      enabled: config.LOGIN_ALERTS ?? true,
      webAppUrl: config.WEB_APP_URL ?? config.CORS_ORIGINS?.at(0) ?? 'http://localhost:5173',
      linkTtlMs: (config.SECURITY_LINK_TTL_HOURS ?? 24) * 3600 * 1000,
    },
  };
}

/**
 * All identity use cases, wrapped by the platform pipeline.
 * @param {import('../ports.js').IdentityDeps} deps
 */
export function buildIdentityHandlers(deps) {
  return {
    requestOtp: makeRequestOtp(deps),
    verifyOtp: makeVerifyOtp(deps),
    refresh: makeRefresh(deps),
    securityNotMe: makeSecurityNotMe(deps),
    ...pickGraduation(makeGraduation(deps)),
    ...makePhoneVerification(deps),
    ...makeSignupPhone(deps),
    ...makeBiometricConsent(deps),
    ...makeRadarConsent(deps),
    ...makeGossipConsent(deps),
    ...pickCampus(makeCampus(deps)),
    ...makeDeviceUseCases(deps),
    ...makeAccountUseCases(deps),
    ...makeWaitlist(deps),
    queries: makeUserQueries(deps),
  };
}

/** The campus use cases served over HTTP (Phase 26). @param {ReturnType<typeof makeCampus>} c */
function pickCampus({ getMyCampus, setMyCampus, requestCampusChange, cancelCampusChange }) {
  return { getMyCampus, setMyCampus, requestCampusChange, cancelCampusChange };
}

/** The graduation use cases served over HTTP. @param {ReturnType<typeof makeGraduation>} g */
function pickGraduation({ setGradYear, requestReverifyOtp, reverify }) {
  return { setGradYear, requestReverifyOtp, reverify };
}
