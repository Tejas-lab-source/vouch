// @ts-check
import { createHash } from 'node:crypto';
import { ServiceError } from '@vouch/contracts';
import { judgeAttempt } from '../domain/otp.js';
import { maskPhone, normaliseIndianMobile } from '../domain/phone.js';
import { orUnavailable } from './errors.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const OTP_TTL_MS = 10 * MINUTE;

/** @param {string} text */
export const sha256Hex = (text) => createHash('sha256').update(text).digest('hex');

/** The OTP key of a sign-up phone code: per number and device (no account yet). */
const signupPhoneKey = (/** @type {Buffer} */ phoneHmac, /** @type {string} */ deviceHash) =>
  `signup-phone:${phoneHmac.toString('hex')}:${deviceHash}`;

/** The AAD a ticket's sealed number is bound to. */
export const ticketAad = (/** @type {string} */ ticketHash) => `identity.signup:${ticketHash}`;

/**
 * Phase 30 (ADR 0138): phone first, before any account exists (face sign-up, step 1).
 *
 * `requestSignupPhoneOtp` never looks the number up: registered, banned and new numbers get the
 * same answer, the same work and the same SMS, so neither the response, its timing nor the SMS
 * tells anyone whether the number is in use. Turnstile, limits per number, IP and device, and the
 * service-wide daily SMS cap all fail closed.
 *
 * `verifySignupPhone` decides only after a correct code: PHONE_IN_USE (the owner is told to sign
 * in with their email) or ACCOUNT_BANNED; otherwise it returns a random single-use ticket. Only
 * the ticket's SHA-256 is stored (Redis, SIGNUP_TICKET_TTL_MINUTES), with the number sealed. No
 * database row is written until the email code succeeds (`verifyOtp`).
 * @param {import('../ports.js').IdentityDeps} deps
 */
export function makeSignupPhone(deps) {
  const { useCase, read, crypto, otpStore, sms, rateLimiter, limits, clock, pii } = deps;

  async function assertAvailable() {
    const result = deps.faceSignup ? await deps.faceSignup({}) : { available: false };
    if (!result.available) throw new ServiceError('FEATURE_DISABLED');
  }

  /** @param {string} input */
  const parse = (input) => {
    const e164 = normaliseIndianMobile(input);
    if (!e164) {
      throw new ServiceError('VALIDATION_FAILED', { message: 'Enter an Indian mobile number.' });
    }
    return { e164, phoneHmac: crypto.hmacPhone(e164) };
  };

  const requestSignupPhoneOtp = useCase(
    'identity.requestSignupPhoneOtp',
    /** @param {{ phone: string, turnstileToken: string, deviceId: string }} input */
    async (input, ctx) => {
      await assertAvailable();
      const { e164, phoneHmac } = parse(input.phone);
      const hex = phoneHmac.toString('hex');
      const deviceHash = sha256Hex(input.deviceId);
      await rateLimiter.hit(
        [
          { key: `identity:sms:phoneHour:${hex}`, max: limits.phoneOtpHour, windowMs: HOUR },
          { key: `identity:sms:phoneDay:${hex}`, max: limits.phoneOtpDay, windowMs: 24 * HOUR },
          {
            key: `identity:signup:ip:${ctx.ip ?? 'unknown'}`,
            max: limits.signupPhoneIpHour ?? 10,
            windowMs: HOUR,
          },
          {
            key: `identity:signup:device:${deviceHash}`,
            max: limits.signupPhoneDeviceHour ?? 5,
            windowMs: HOUR,
          },
        ],
        { failClosed: true },
      );
      if (!(await deps.captcha.verify(input.turnstileToken, ctx.ip ?? '')))
        throw new ServiceError('CAPTCHA_FAILED');
      await rateLimiter
        .hit([{ key: 'identity:sms:all', max: limits.smsDailyCap, windowMs: 24 * HOUR }], {
          failClosed: true,
        })
        .catch((/** @type {any} */ err) => {
          if (err?.code === 'RATE_LIMITED') {
            deps.logger?.warn({ cap: limits.smsDailyCap }, 'SMS daily cap reached');
            throw new ServiceError('TEMPORARILY_UNAVAILABLE', {
              message: 'Phone codes are paused for today. Try again tomorrow.',
            });
          }
          throw err;
        });
      const code = crypto.randomCode();
      await orUnavailable(() =>
        otpStore.save(
          signupPhoneKey(phoneHmac, deviceHash),
          crypto.hashCode(phoneHmac, code),
          OTP_TTL_MS,
        ),
      );
      await orUnavailable(() => sms.sendOtp({ to: e164, code }));
      return { sent: /** @type {const} */ (true) };
    },
    { authz: 'public', idempotent: true },
  );

  const verifySignupPhone = useCase(
    'identity.verifySignupPhone',
    /** @param {{ phone: string, code: string, deviceId: string }} input */
    async (input, ctx) => {
      await assertAvailable();
      const { e164, phoneHmac } = parse(input.phone);
      await rateLimiter.hit(
        [
          {
            key: `identity:verify:ip:${ctx.ip ?? 'unknown'}`,
            max: limits.verifyIp15m,
            windowMs: 15 * MINUTE,
          },
        ],
        { failClosed: true },
      );
      const deviceHash = sha256Hex(input.deviceId);
      const key = signupPhoneKey(phoneHmac, deviceHash);
      const saved = await orUnavailable(() => otpStore.get(key));
      if (!saved) throw new ServiceError('OTP_EXPIRED');
      if (!crypto.safeEqual(saved.codeHash, crypto.hashCode(phoneHmac, input.code))) {
        const attemptsAfter = await orUnavailable(() => otpStore.addFailedAttempt(key));
        if (judgeAttempt({ matches: false, attemptsAfter }) === 'exhausted') {
          await orUnavailable(() => otpStore.consume(key));
          throw new ServiceError('OTP_ATTEMPTS_EXHAUSTED');
        }
        throw new ServiceError('OTP_INVALID');
      }
      if (!(await orUnavailable(() => otpStore.consume(key))))
        throw new ServiceError('OTP_INVALID');
      // Only the number's owner (who knows the code) learns this.
      if (await read((stores) => stores.bannedPhones.isBanned(phoneHmac, clock.now()))) {
        throw new ServiceError('ACCOUNT_BANNED');
      }
      if (await read((stores) => stores.users.findByPhoneHmac(phoneHmac))) {
        throw new ServiceError('PHONE_IN_USE', {
          message: 'This number already has an account. Sign in with your email instead.',
        });
      }
      const tickets = /** @type {import('../ports.js').SignupTicketStore} */ (deps.signupTickets);
      const ttlMs = deps.signupTicketTtlMs ?? 30 * MINUTE;
      const signupTicket = crypto.randomToken();
      const hash = sha256Hex(signupTicket);
      const now = clock.now();
      await orUnavailable(() =>
        tickets.save(
          hash,
          {
            phoneHmac: phoneHmac.toString('hex'),
            phoneEnc: pii.seal(e164, ticketAad(hash)).toString('base64'),
            deviceHash,
            createdAt: now.toISOString(),
          },
          ttlMs,
        ),
      );
      return {
        signupTicket,
        expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
        phone: maskPhone(e164),
      };
    },
    { authz: 'public' },
  );

  return { requestSignupPhoneOtp, verifySignupPhone };
}
