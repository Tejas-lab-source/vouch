// @ts-check
import { ServiceError, userGraduationChanged } from '@vouch/contracts';
import { findCollegeForDomain, normaliseEmail } from '../domain/email.js';
import { acceptableGradYear, graduationOf } from '../domain/graduation.js';
import { judgeAttempt } from '../domain/otp.js';
import { orUnavailable } from './errors.js';
import { makeSessionGuard } from './sessions.js';

const MINUTE = 60 * 1000;
const OTP_TTL_MS = 10 * MINUTE;

/** The OTP key of a re-verification code: per account, so it never collides with sign-in. */
const reverifyKey = (/** @type {string} */ userId, /** @type {Buffer} */ emailHmac) =>
  `reverify:${userId}:${emailHmac.toString('hex')}`;

/**
 * Graduation (Phase 15A, ADR 0038): the grad year for older accounts, the college-email
 * re-verification, and the daily job that moves accounts to `due_soon` and `lapsed`.
 * @param {import('../ports.js').IdentityDeps} deps
 */
export function makeGraduation(deps) {
  const { useCase, uow, read, crypto, otpStore, email, colleges, clock, rateLimiter, graduation } =
    deps;
  const { sensitive } = makeSessionGuard({ read });
  /** @param {import('../../../platform/use-case.js').CallContext} ctx */
  const userIdOf = (ctx) => /** @type {string} */ (ctx.actor?.userId);

  /**
   * Stores the state and emits the change, inside the caller's transaction.
   * @param {{ stores: import('../ports.js').IdentityStores, emit: (e: any, p: any) => Promise<unknown> }} tx
   * @param {string} userId @param {number | null} gradYear @param {'ok' | 'due_soon' | 'lapsed'} status
   * @param {{ verified?: boolean }} [options]
   */
  async function record({ stores, emit }, userId, gradYear, status, options = {}) {
    const now = clock.now();
    await stores.users.setGraduation(userId, {
      gradYear,
      status,
      verifiedAt: options.verified ? now : null,
    });
    await emit(userGraduationChanged, {
      userId,
      status,
      gradYear,
      changedAt: now.toISOString(),
    });
  }

  const setGradYear = useCase(
    'identity.setGradYear',
    /** @param {{ gradYear: number }} input */
    async (input, ctx) => {
      const userId = userIdOf(ctx);
      return uow.run(async (tx) => {
        const user = await tx.stores.users.findById(userId);
        if (!user) throw new ServiceError('UNAUTHENTICATED');
        if (user.gradYear !== null) throw new ServiceError('GRAD_YEAR_ALREADY_SET');
        const { status } = graduationOf(
          { ...user, gradYear: input.gradYear },
          clock.now(),
          graduation,
        );
        const state = status === 'due_soon' || status === 'lapsed' ? status : 'ok';
        await record(tx, userId, input.gradYear, state);
        return { gradYear: input.gradYear, status: state };
      });
    },
  );

  const requestReverifyOtp = useCase(
    'identity.requestReverifyOtp',
    /** @param {{ email: string }} input */
    sensitive(async (input, ctx) => {
      const userId = userIdOf(ctx);
      const normalised = normaliseEmail(input.email);
      const user = await read((stores) => stores.users.findById(userId));
      if (!normalised || !user) throw new ServiceError('EMAIL_DOMAIN_NOT_ALLOWED');
      const college = findCollegeForDomain(normalised.domain, await colleges.all());
      if (!college || college.id !== user.collegeId) {
        throw new ServiceError('EMAIL_DOMAIN_NOT_ALLOWED', {
          message: 'Use an email address of your own college.',
        });
      }
      await rateLimiter.hit(
        [{ key: `identity:reverify:user:${userId}`, max: 3, windowMs: 15 * MINUTE }],
        { failClosed: true },
      );
      const emailHmac = crypto.hmacEmail(normalised.address);
      const code = crypto.randomCode();
      await orUnavailable(() =>
        otpStore.save(reverifyKey(userId, emailHmac), crypto.hashCode(emailHmac, code), OTP_TTL_MS),
      );
      await orUnavailable(() => email.sendOtp({ to: normalised.address, code, emailHmac }));
      return { sent: /** @type {const} */ (true) };
    }),
  );

  const reverify = useCase(
    'identity.reverify',
    /** @param {{ email: string, code: string, gradYear: number }} input */
    sensitive(async (input, ctx) => {
      const userId = userIdOf(ctx);
      const normalised = normaliseEmail(input.email);
      if (!normalised) throw new ServiceError('OTP_INVALID');
      const emailHmac = crypto.hmacEmail(normalised.address);
      const key = reverifyKey(userId, emailHmac);
      const saved = await orUnavailable(() => otpStore.get(key));
      if (!saved) throw new ServiceError('OTP_EXPIRED');
      if (!crypto.safeEqual(saved.codeHash, crypto.hashCode(emailHmac, input.code))) {
        const attemptsAfter = await orUnavailable(() => otpStore.addFailedAttempt(key));
        if (judgeAttempt({ matches: false, attemptsAfter }) === 'exhausted') {
          await orUnavailable(() => otpStore.consume(key));
          throw new ServiceError('OTP_ATTEMPTS_EXHAUSTED');
        }
        throw new ServiceError('OTP_INVALID');
      }
      if (!acceptableGradYear(input.gradYear, clock.now(), graduation)) {
        throw new ServiceError('VALIDATION_FAILED', {
          message: 'Your graduation year must still be ahead.',
        });
      }
      // The code was sent only after the college check, so the address is the user's college.
      if (!(await orUnavailable(() => otpStore.consume(key))))
        throw new ServiceError('OTP_INVALID');
      await uow.run((tx) => record(tx, userId, input.gradYear, 'ok', { verified: true }));
      return { gradYear: input.gradYear, status: /** @type {const} */ ('ok') };
    }),
  );

  /**
   * The daily job: moves college-email accounts whose state changed (`ok → due_soon`,
   * `→ lapsed`), at most `limit` per run (the next run continues).
   * @param {number} [limit]
   * @returns {Promise<number>} accounts changed
   */
  async function tick(limit = 500) {
    const now = clock.now();
    const candidates = await read((stores) =>
      stores.users.graduationCandidates(now, graduation, limit),
    );
    let changed = 0;
    for (const user of candidates) {
      const { status } = graduationOf(user, now, graduation);
      if (status !== 'due_soon' && status !== 'lapsed') continue;
      if (status === user.graduationStatus) continue;
      await uow.run((tx) => record(tx, user.id, user.gradYear, status));
      changed += 1;
    }
    return changed;
  }

  /** `{ gradYear, status, dueAt }` for the user's own profile. @param {string} userId */
  async function graduationFor(userId) {
    const user = await read((stores) => stores.users.findById(userId));
    if (!user) return null;
    const computed = graduationOf(user, clock.now(), graduation);
    // A stored `lapsed` stays until re-verified, even if the rules change.
    const status =
      user.graduationStatus === 'lapsed' && computed.status !== 'not_applicable'
        ? 'lapsed'
        : computed.status;
    return {
      gradYear: user.gradYear,
      status,
      dueAt: computed.dueAt?.toISOString() ?? null,
    };
  }

  return { setGradYear, requestReverifyOtp, reverify, tick, graduationFor };
}
