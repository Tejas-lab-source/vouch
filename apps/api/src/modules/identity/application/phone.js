// @ts-check
import { ServiceError } from '@vouch/contracts';
import { judgeAttempt } from '../domain/otp.js';
import { maskPhone, normaliseIndianMobile } from '../domain/phone.js';
import { orUnavailable } from './errors.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const OTP_TTL_MS = 10 * MINUTE;

/** The OTP key of a phone code: per account and number. */
const phoneKey = (/** @type {string} */ userId, /** @type {Buffer} */ phoneHmac) =>
  `phone:${userId}:${phoneHmac.toString('hex')}`;

/**
 * Phone verification for Path 2 (Phase 15A, ADRs 0030 and 0039): an SMS code confirms an Indian
 * mobile number. One account per number (`phone_hmac` is unique); the number itself is kept
 * only encrypted. Sending is rate-limited per number and per account, and a daily cap on all
 * SMS fails closed so an attacker cannot run up the bill (SMS pumping).
 * @param {import('../ports.js').IdentityDeps} deps
 */
export function makePhoneVerification(deps) {
  /** 1 while the daily SMS cap refuses codes (the Grafana alert), 0 after a code is sent. @param {number} v */
  const smsCapGauge = (v) =>
    /** @type {any} */ (deps).metrics?.setGauge(
      'vouch_sms_cap_reached',
      'Phase 15A: 1 while SMS_DAILY_CAP is refusing phone codes (fails closed), else 0.',
      {},
      v,
    );
  const { useCase, uow, read, crypto, otpStore, sms, rateLimiter, limits, clock, pii } = deps;
  /** @param {import('../../../platform/use-case.js').CallContext} ctx */
  const userIdOf = (ctx) => /** @type {string} */ (ctx.actor?.userId);

  /** @param {string} input */
  const parse = (input) => {
    const e164 = normaliseIndianMobile(input);
    if (!e164) {
      throw new ServiceError('VALIDATION_FAILED', { message: 'Enter an Indian mobile number.' });
    }
    return { e164, phoneHmac: crypto.hmacPhone(e164) };
  };

  /** @param {string} userId */
  async function pathTwoUser(userId) {
    const user = await read((stores) => stores.users.findById(userId));
    if (!user || user.verificationMethod !== 'id_card') {
      throw new ServiceError('FORBIDDEN', {
        message: 'Phone verification is for sign-ups with a student ID.',
      });
    }
    return user;
  }

  /** @param {Buffer} phoneHmac @param {string} userId */
  async function assertFree(phoneHmac, userId) {
    // A banned number first: a banned person's number is refused as banned (no code is sent),
    // even while the banned account still holds it.
    if (await read((stores) => stores.bannedPhones.isBanned(phoneHmac, clock.now()))) {
      throw new ServiceError('ACCOUNT_BANNED');
    }
    const holder = await read((stores) => stores.users.findByPhoneHmac(phoneHmac));
    if (holder && holder.id !== userId) throw new ServiceError('PHONE_IN_USE');
  }

  const requestPhoneOtp = useCase(
    'identity.requestPhoneOtp',
    /** @param {{ phone: string }} input */
    async (input, ctx) => {
      const userId = userIdOf(ctx);
      await pathTwoUser(userId);
      const { e164, phoneHmac } = parse(input.phone);
      const hex = phoneHmac.toString('hex');
      await rateLimiter.hit(
        [
          { key: `identity:sms:phoneHour:${hex}`, max: limits.phoneOtpHour, windowMs: HOUR },
          { key: `identity:sms:phoneDay:${hex}`, max: limits.phoneOtpDay, windowMs: 24 * HOUR },
          { key: `identity:sms:user:${userId}`, max: limits.phoneOtpDay, windowMs: 24 * HOUR },
        ],
        { failClosed: true },
      );
      await assertFree(phoneHmac, userId);
      // The whole service's SMS budget for the day, counted before sending (fails closed).
      await rateLimiter
        .hit([{ key: 'identity:sms:all', max: limits.smsDailyCap, windowMs: 24 * HOUR }], {
          failClosed: true,
        })
        .catch((/** @type {any} */ err) => {
          if (err?.code === 'RATE_LIMITED') {
            deps.logger?.warn({ cap: limits.smsDailyCap }, 'SMS daily cap reached');
            smsCapGauge(1);
            throw new ServiceError('TEMPORARILY_UNAVAILABLE', {
              message: 'Phone codes are paused for today. Try again tomorrow.',
            });
          }
          throw err;
        });
      const code = crypto.randomCode();
      await orUnavailable(() =>
        otpStore.save(phoneKey(userId, phoneHmac), crypto.hashCode(phoneHmac, code), OTP_TTL_MS),
      );
      await orUnavailable(() => sms.sendOtp({ to: e164, code }));
      smsCapGauge(0);
      return { sent: /** @type {const} */ (true) };
    },
  );

  const verifyPhone = useCase(
    'identity.verifyPhone',
    /** @param {{ phone: string, code: string }} input */
    async (input, ctx) => {
      const userId = userIdOf(ctx);
      await pathTwoUser(userId);
      const { e164, phoneHmac } = parse(input.phone);
      const key = phoneKey(userId, phoneHmac);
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
      await assertFree(phoneHmac, userId);
      if (!(await orUnavailable(() => otpStore.consume(key))))
        throw new ServiceError('OTP_INVALID');
      await uow
        .run(({ stores }) =>
          stores.users.setPhone(userId, {
            phoneHmac,
            phoneEnc: pii.seal(e164, `identity.phone:${userId}`),
            at: clock.now(),
          }),
        )
        .catch((/** @type {any} */ err) => {
          if (err?.code === '23505') throw new ServiceError('PHONE_IN_USE'); // a race
          throw err;
        });
      return { phoneVerified: /** @type {const} */ (true), phone: maskPhone(e164) };
    },
  );

  return { requestPhoneOtp, verifyPhone };
}
