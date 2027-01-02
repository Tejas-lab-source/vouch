// @ts-check
import { ServiceError, userCreated } from '@vouch/contracts';
import { isAdult } from '../domain/age.js';
import { findCollegeForDomain, normaliseEmail } from '../domain/email.js';
import { normaliseInviteCode } from '../domain/invite.js';
import { acceptableGradYear } from '../domain/graduation.js';
import { judgeAttempt } from '../domain/otp.js';
import { orUnavailable } from './errors.js';
import { ticketAad } from './signup-phone.js';
import { afterSignIn, signIn } from './sign-in.js';
import { studentVerifiedOf, tokenPair } from './sessions.js';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/**
 * @typedef {object} VerifyInput
 * @property {string} email
 * @property {string} code
 * @property {import('./sign-in.js').SignInDevice} device
 * @property {{ firstName?: string, birthDate: string, gradYear?: number, collegeId?: string, inviteCode?: string, consent: { noticeVersion: string, purposes: string[] }, biometricConsent?: true, signupTicket?: string, signupDeviceId?: string }} [signup]
 * @property {'college_email' | 'id_card' | 'face'} [verification]
 */

/**
 * @typedef {object} Admission
 * @property {import('../ports.js').College} college
 * @property {boolean} viaIdCard
 * @property {boolean} viaFace  Phase 30: phone + face sign-up; the college is only claimed.
 * @property {boolean} phoneRequired  Phase 31 (ADR 0144): a face sign-up needs a phone ticket
 *   (FACE_SIGNUP_PHONE_REQUIRED, read now, when the account is created).
 * @property {Buffer | null} inviteHash  Set when the college is invite-only.
 */

/**
 * Verifies the code and signs in, creating the account when needed.
 * - Wrong code: counts an attempt; the 5th wrong attempt burns the code.
 * - New email without `signup`: SIGNUP_DETAILS_REQUIRED, without consuming the code or counting
 *   an attempt, so the client can retry with the same code until it expires.
 * - Deleted account still being erased: FORBIDDEN. Banned: ACCOUNT_BANNED, also for a new
 *   sign-up whose email belongs to an erased account that is still banned (Phase 10).
 * - ID-card sign-up (`verification: 'id_card'`, any email, `signup.collegeId`): the account is
 *   created `pending_review` until staff approve the student ID and selfie (Phase 10).
 * - Invite-only college (Phase 15): a new sign-up needs a usable `signup.inviteCode`
 *   (INVITE_CODE_REQUIRED / INVITE_CODE_INVALID). The college and the invite are checked before
 *   the code is consumed, so the client can retry with the same code; the invite's use is
 *   counted in the sign-up transaction.
 * Not replayed through the idempotency store: results hold refresh tokens.
 * @param {import('../ports.js').IdentityDeps} deps
 */
export function makeVerifyOtp(deps) {
  const {
    useCase,
    rateLimiter,
    limits,
    crypto,
    otpStore,
    read,
    uow,
    colleges,
    clock,
    newId,
    tokens,
    privacyNoticeVersion,
    idCardFallback,
    inviteOnly,
  } = deps;
  /**
   * The college a new account joins, and the hashed invite when the college is invite-only.
   * @param {string} domain
   * @param {VerifyInput} input
   * @returns {Promise<Admission>}
   */
  const admit = async (domain, input) => {
    const signup = /** @type {NonNullable<VerifyInput['signup']>} */ (input.signup);
    const all = await colleges.all();
    const byDomain = findCollegeForDomain(domain, all);
    const viaIdCard = !byDomain && input.verification === 'id_card';
    // Phase 30 (owner decision 5): a college-domain email always follows the college-email
    // rules, even with a ticket; its phone is not attached.
    const viaFace = !byDomain && input.verification === 'face';
    if (viaIdCard && !idCardFallback) throw new ServiceError('FEATURE_DISABLED');
    const availability = viaFace && deps.faceSignup ? await deps.faceSignup({}) : null;
    if (viaFace && !availability?.available) throw new ServiceError('FEATURE_DISABLED');
    const phoneRequired = viaFace && availability?.phoneRequired !== false;
    const college =
      byDomain ?? (viaIdCard || viaFace ? all.find((c) => c.id === signup.collegeId) : undefined);
    if (!college) {
      if (viaIdCard || viaFace) {
        throw new ServiceError('VALIDATION_FAILED', { message: 'Choose your college.' });
      }
      throw new ServiceError('EMAIL_DOMAIN_NOT_ALLOWED');
    }
    if (!(await inviteOnly(college.id))) {
      return { college, viaIdCard, viaFace, phoneRequired, inviteHash: null };
    }
    if (!signup.inviteCode) throw new ServiceError('INVITE_CODE_REQUIRED');
    const normalisedCode = normaliseInviteCode(signup.inviteCode);
    const inviteHash = normalisedCode ? crypto.hashToken(normalisedCode) : null;
    const usable =
      inviteHash &&
      (await read((stores) => stores.inviteCodes.findUsable(inviteHash, college.id, clock.now())));
    if (!inviteHash || !usable) throw new ServiceError('INVITE_CODE_INVALID');
    return { college, viaIdCard, viaFace, phoneRequired, inviteHash };
  };

  /**
   * Phase 30 (ADR 0138): the phone-first ticket of a face sign-up, read without using it up,
   * bound to the device it was made on, and its number checked again (banned, or taken since).
   * @param {VerifyInput} input
   */
  const ticketFor = async (input) => {
    const signup = /** @type {NonNullable<VerifyInput['signup']>} */ (input.signup);
    if (!signup.signupTicket || !signup.signupDeviceId) {
      throw new ServiceError('SIGNUP_TICKET_INVALID');
    }
    const hash = crypto.sha256Hex(signup.signupTicket);
    const tickets = /** @type {import('../ports.js').SignupTicketStore} */ (deps.signupTickets);
    const ticket = await orUnavailable(() => tickets.peek(hash));
    if (!ticket || !crypto.safeEqual(ticket.deviceHash, crypto.sha256Hex(signup.signupDeviceId))) {
      throw new ServiceError('SIGNUP_TICKET_INVALID');
    }
    const phoneHmac = Buffer.from(ticket.phoneHmac, 'hex');
    if (await read((stores) => stores.bannedPhones.isBanned(phoneHmac, clock.now()))) {
      throw new ServiceError('ACCOUNT_BANNED');
    }
    if (await read((stores) => stores.users.findByPhoneHmac(phoneHmac))) {
      throw new ServiceError('PHONE_IN_USE', {
        message: 'This number already has an account. Sign in with your email instead.',
      });
    }
    return { hash, phoneHmac };
  };

  /**
   * Phase 31 (ADR 0144): the phone rule, enforced here, when the account is created.
   * - Phone required: the ticket is needed (SIGNUP_TICKET_INVALID without one), as Phase 30.
   * - Not required: no ticket and no phone; the device id is still needed (the per-device limit).
   *   A ticket made before the setting changed still brings its verified number, and an expired
   *   one is ignored, so changing the setting mid-sign-up never leaves anyone stuck.
   * @param {VerifyInput} input @param {Admission} admission
   */
  const faceTicketFor = async (input, admission) => {
    const signup = /** @type {NonNullable<VerifyInput['signup']>} */ (input.signup);
    if (admission.phoneRequired) return ticketFor(input);
    if (!signup.signupDeviceId) {
      throw new ServiceError('VALIDATION_FAILED', { message: 'Update the app to continue.' });
    }
    if (!signup.signupTicket) return null;
    try {
      return await ticketFor(input);
    } catch (error) {
      if (error instanceof ServiceError && error.code === 'SIGNUP_TICKET_INVALID') return null;
      throw error;
    }
  };

  return useCase(
    'identity.verifyOtp',
    /** @param {VerifyInput} input */
    async (input, ctx) => {
      const normalised = normaliseEmail(input.email);
      if (!normalised) throw new ServiceError('OTP_INVALID');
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
      const emailHmac = crypto.hmacEmail(normalised.address);
      const key = emailHmac.toString('hex');

      const record = await orUnavailable(() => otpStore.get(key));
      if (!record)
        throw new ServiceError('OTP_EXPIRED', {
          message: 'The code has expired. Request a new one.',
        });
      if (!crypto.safeEqual(record.codeHash, crypto.hashCode(emailHmac, input.code))) {
        const attemptsAfter = await orUnavailable(() => otpStore.addFailedAttempt(key));
        if (judgeAttempt({ matches: false, attemptsAfter }) === 'exhausted') {
          await orUnavailable(() => otpStore.consume(key));
          throw new ServiceError('OTP_ATTEMPTS_EXHAUSTED');
        }
        throw new ServiceError('OTP_INVALID');
      }

      const existing = await read((stores) => stores.users.findByEmailHmac(emailHmac));
      // A banned email never signs in or up again while its ban lasts, also through a new
      // account made after a deletion. A banned account itself goes on to the appeal path
      // below. Only the email owner (who knows the code) learns this.
      if (existing?.status !== 'banned') {
        const banned = await read((stores) => stores.bannedEmails.isBanned(emailHmac, clock.now()));
        if (banned) {
          await orUnavailable(() => otpStore.consume(key));
          throw new ServiceError('ACCOUNT_BANNED');
        }
      }
      if (
        existing &&
        (existing.verificationMethod ?? 'college_email') === 'college_email' &&
        !findCollegeForDomain(normalised.domain, await colleges.all())
      ) {
        // Phase 15A: a personal email signs in only to a Path 2 (ID-card) account. A
        // college-email account's address is always on a college domain, so this only
        // happens when that domain was removed; nobody gets in through a personal address.
        throw new ServiceError('EMAIL_DOMAIN_NOT_ALLOWED');
      }
      if (!existing && !input.signup) {
        // Phase 24 (D8): the email owner (who knows the code) sees which college verified them,
        // read-only. Public information; nothing about the account.
        const college = findCollegeForDomain(normalised.domain, await colleges.all());
        throw new ServiceError('SIGNUP_DETAILS_REQUIRED', {
          ...(college
            ? {
                details: {
                  collegeName: college.name,
                  collegeShortName: college.shortName ?? null,
                  // Phase 33: the sign-up form shows the invite field only when it is needed.
                  inviteRequired: await inviteOnly(college.id),
                },
              }
            : {}),
        });
      }
      // A new account: its college and, if the college is invite-only, the invite, both
      // checked before the code is used up.
      const admission = existing ? null : await admit(normalised.domain, input);
      // Phase 15A (ADR 0032): a Path 2 sign-up needs the separate biometric consent; so does a
      // Phase 30 face sign-up.
      if ((admission?.viaIdCard || admission?.viaFace) && input.signup?.biometricConsent !== true) {
        throw new ServiceError('VALIDATION_FAILED', {
          message: 'Agree to the live face check to continue.',
        });
      }
      // Phase 15A (ADR 0038): college-email accounts give a graduation year that is still ahead.
      if (admission && !admission.viaIdCard && deps.graduation.requireAtSignup) {
        const signup = /** @type {NonNullable<VerifyInput['signup']>} */ (input.signup);
        const now = clock.now();
        if (signup.gradYear === undefined) {
          throw new ServiceError('VALIDATION_FAILED', { message: 'Add your graduation year.' });
        }
        if (!acceptableGradYear(signup.gradYear, now, deps.graduation)) {
          throw new ServiceError('VALIDATION_FAILED', {
            message: 'Your graduation year must still be ahead.',
          });
        }
      }
      // Phase 30: every check of a face sign-up runs before the email code or the ticket is used
      // up, so a failed check costs neither (the college-email route is unchanged).
      const faceTicket = admission?.viaFace ? await faceTicketFor(input, admission) : null;
      if (admission?.viaFace) {
        const signup = /** @type {NonNullable<VerifyInput['signup']>} */ (input.signup);
        if (signup.consent.noticeVersion !== privacyNoticeVersion) {
          throw new ServiceError('VALIDATION_FAILED', {
            message: 'Accept the current privacy notice to continue.',
          });
        }
        if (!isAdult(signup.birthDate, clock.now())) throw new ServiceError('UNDERAGE');
        // Phase 31 (ADR 0144): without the phone step, face sign-ups are limited per device and
        // per IP (failing closed), counted only once every other check has passed.
        if (!faceTicket) {
          await rateLimiter.hit(
            [
              {
                key: `identity:facesignup:device:${crypto.sha256Hex(/** @type {string} */ (signup.signupDeviceId))}`,
                max: limits.faceSignupDeviceDay ?? 3,
                windowMs: DAY,
              },
              {
                key: `identity:facesignup:ip:${ctx.ip ?? 'unknown'}`,
                max: limits.faceSignupIpDay ?? 20,
                windowMs: DAY,
              },
            ],
            { failClosed: true },
          );
        }
      }
      if (!(await orUnavailable(() => otpStore.consume(key))))
        throw new ServiceError('OTP_INVALID');

      if (existing) {
        if (existing.status === 'deleted') {
          throw new ServiceError('FORBIDDEN', { message: 'This account is being deleted.' });
        }
        if (existing.status === 'banned') {
          // Phase 15A (ADR 0035): the email owner gets an appeal-only token (30 minutes),
          // usable only to appeal this ban or check the appeal. Only a hash is stored.
          const appealToken = crypto.randomToken();
          await uow.run(({ stores }) =>
            stores.appealTokens.insert({
              tokenHash: crypto.hashToken(appealToken),
              userId: existing.id,
              at: clock.now(),
              expiresAt: new Date(clock.now().getTime() + deps.appealTokenTtlMs),
            }),
          );
          throw new ServiceError('ACCOUNT_BANNED', { details: { appealToken } });
        }
        const session = await uow.run(async ({ stores, emit }) => {
          // Contact data is kept encrypted from the next sign-in on (ADR 0030).
          if (!existing.emailEnc) {
            await stores.users.setEmailEnc(
              existing.id,
              deps.pii.seal(normalised.address, `identity.email:${existing.id}`),
            );
          }
          return signIn(stores, emit, deps, {
            userId: existing.id,
            device: input.device,
            newUser: false,
          });
        });
        await afterSignIn(deps, session, {
          address: normalised.address,
          emailHmac,
          platform: input.device.platform,
        });
        return {
          tokens: await tokenPair(tokens, {
            userId: existing.id,
            ...session,
            pendingReview: existing.status === 'pending_review',
            studentVerified: studentVerifiedOf(existing),
          }),
          user: { userId: existing.publicId, status: existing.status, newUser: false },
        };
      }

      const signup = /** @type {NonNullable<VerifyInput['signup']>} */ (input.signup);
      if (signup.consent.noticeVersion !== privacyNoticeVersion) {
        throw new ServiceError('VALIDATION_FAILED', {
          message: 'Accept the current privacy notice to continue.',
        });
      }
      const now = clock.now();
      if (!isAdult(signup.birthDate, now)) throw new ServiceError('UNDERAGE');
      const { college, viaIdCard, viaFace, inviteHash } = /** @type {Admission} */ (admission);
      /** @type {'active' | 'pending_review'} */
      const status = viaIdCard || viaFace ? 'pending_review' : 'active';
      /** @type {'college_email' | 'id_card' | 'face'} */
      const method = viaFace ? 'face' : viaIdCard ? 'id_card' : 'college_email';
      // Phase 30: the ticket is used once, here; a second request with it gets nothing.
      const tickets = /** @type {import('../ports.js').SignupTicketStore} */ (deps.signupTickets);
      const claimed = faceTicket ? await orUnavailable(() => tickets.claim(faceTicket.hash)) : null;
      if (faceTicket && !claimed) throw new ServiceError('SIGNUP_TICKET_INVALID');

      const userId = newId();
      const publicId = crypto.randomPublicId();
      const session = await uow
        .run(async ({ stores, emit }) => {
          const inviteCodeId = inviteHash
            ? await stores.inviteCodes.redeem(inviteHash, college.id, now)
            : null;
          // Used up or expired since the check above (a race for the last use).
          if (inviteHash && !inviteCodeId) throw new ServiceError('INVITE_CODE_INVALID');
          await stores.users.insert({
            id: userId,
            publicId,
            collegeId: college.id,
            emailHmac,
            status,
            birthDate: signup.birthDate,
            gradYear: signup.gradYear ?? null,
            createdAt: now,
            inviteCodeId,
            verificationMethod: method,
            emailEnc: deps.pii.seal(normalised.address, `identity.email:${userId}`),
          });
          if (claimed && faceTicket) {
            // The verified number moves from the ticket to the account, sealed for this user.
            const e164 = deps.pii.open(
              Buffer.from(claimed.phoneEnc, 'base64'),
              ticketAad(faceTicket.hash),
            );
            await stores.users.setPhone(userId, {
              phoneHmac: faceTicket.phoneHmac,
              phoneEnc: deps.pii.seal(e164.toString('utf8'), `identity.phone:${userId}`),
              at: now,
            });
          }
          await stores.consents.insert({
            id: newId(),
            userId,
            noticeVersion: signup.consent.noticeVersion,
            purposes:
              viaIdCard || viaFace
                ? [...new Set([...signup.consent.purposes, 'biometric'])]
                : signup.consent.purposes,
            at: now,
          });
          await emit(userCreated, {
            userId,
            publicId,
            collegeId: college.id,
            clusterId: college.clusterId,
            birthDate: signup.birthDate,
            status,
            verificationMethod: method,
            createdAt: now.toISOString(),
            // Phase 24 (ADR 0119): identity never stores the name; profiles does.
            ...(signup.firstName ? { firstName: signup.firstName } : {}),
          });
          return signIn(stores, emit, deps, { userId, device: input.device, newUser: true });
        })
        .catch(async (/** @type {any} */ err) => {
          // Phase 30: another account took the number meanwhile (unique phone_hmac).
          if (
            claimed &&
            err?.code === '23505' &&
            String(err?.constraint_name ?? err?.message).includes('phone')
          ) {
            throw new ServiceError('PHONE_IN_USE', {
              message: 'This number already has an account. Sign in with your email instead.',
            });
          }
          // Nothing was committed: give the ticket back so the person can try again.
          if (claimed && faceTicket) {
            await tickets
              .restore(faceTicket.hash, claimed, deps.signupTicketTtlMs ?? 30 * MINUTE)
              .catch(() => {});
          }
          throw err;
        });
      return {
        tokens: await tokenPair(tokens, {
          userId,
          ...session,
          pendingReview: status === 'pending_review',
          studentVerified: studentVerifiedOf({ status, verificationMethod: method }),
        }),
        user: { userId: publicId, status, newUser: true },
      };
    },
    { authz: 'public' },
  );
}
