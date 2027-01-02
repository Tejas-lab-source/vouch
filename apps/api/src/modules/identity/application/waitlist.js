// @ts-check
import { ServiceError } from '@vouch/contracts';
import { findCollegeForDomain, normaliseEmail } from '../domain/email.js';

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

/** Phase 33, Stage 6: the waitlist consent text version (shown next to the tick box). */
export const WAITLIST_CONSENT_VERSION = '2027-01-waitlist-1';

/** Fixed limits, for joining and for removing apart: 3 per address a day, 10 per IP an hour. */
export const WAITLIST_LIMITS = Object.freeze({ emailDay: 3, ipHour: 10 });

/**
 * Phase 33, Stage 6 (`launch.waitlist.v1`): people at colleges that are not on Vouch yet leave an
 * email address, with consent. Email only. The answer is the same whether or not the address was
 * already on the list, and for a college that is already open (nothing is stored then: they can
 * sign up), so it never tells who is on it. No message is sent, and nothing is used for marketing
 * unless `marketing` was ticked.
 * @param {import('../ports.js').IdentityDeps} deps
 */
export function makeWaitlist({ useCase, rateLimiter, captcha, colleges, crypto, pii, uow, clock }) {
  /**
   * Joining and removing are counted apart, so a person who joined three times can still leave.
   * @param {'join' | 'remove'} kind @param {string} key @param {string | undefined} ip
   */
  const limit = (kind, key, ip) =>
    rateLimiter.hit(
      [
        {
          key: `identity:waitlist:${kind}:email:${key}`,
          max: WAITLIST_LIMITS.emailDay,
          windowMs: DAY,
        },
        {
          key: `identity:waitlist:${kind}:ip:${ip ?? 'unknown'}`,
          max: WAITLIST_LIMITS.ipHour,
          windowMs: HOUR,
        },
      ],
      { failClosed: true },
    );

  const joinWaitlist = useCase(
    'identity.joinWaitlist',
    /** @param {{ email: string, turnstileToken: string, consent: true, marketing?: boolean }} input */
    async (input, ctx) => {
      const normalised = normaliseEmail(input.email);
      if (!normalised)
        throw new ServiceError('VALIDATION_FAILED', { message: 'Enter a valid email address.' });
      const emailHmac = crypto.hmacEmail(normalised.address);
      await limit('join', emailHmac.toString('hex'), ctx.ip);
      if (!(await captcha.verify(input.turnstileToken, ctx.ip ?? '')))
        throw new ServiceError('CAPTCHA_FAILED');
      const removeCode = crypto.randomToken();
      if (findCollegeForDomain(normalised.domain, await colleges.all())) {
        return { joined: /** @type {const} */ (true), removeCode };
      }
      await uow.run(({ stores }) =>
        stores.waitlist.upsert({
          emailHmac,
          emailEnc: pii.seal(normalised.address, `identity.waitlist:${emailHmac.toString('hex')}`),
          domain: normalised.domain,
          marketing: input.marketing === true,
          consentVersion: WAITLIST_CONSENT_VERSION,
          removeHash: crypto.hashToken(removeCode),
          at: clock.now(),
        }),
      );
      return { joined: /** @type {const} */ (true), removeCode };
    },
    { authz: 'public', flag: 'launch.waitlist.v1', idempotent: false },
  );

  // Removal works while the flag is off too: a person can always leave.
  const leaveWaitlist = useCase(
    'identity.leaveWaitlist',
    /** @param {{ email: string, removeCode: string }} input */
    async (input, ctx) => {
      const normalised = normaliseEmail(input.email);
      if (!normalised)
        throw new ServiceError('VALIDATION_FAILED', { message: 'Enter a valid email address.' });
      const emailHmac = crypto.hmacEmail(normalised.address);
      await limit('remove', emailHmac.toString('hex'), ctx.ip);
      await uow.run(({ stores }) =>
        stores.waitlist.remove(emailHmac, crypto.hashToken(input.removeCode)),
      );
      return { removed: /** @type {const} */ (true) };
    },
    { authz: 'public', idempotent: false },
  );

  return { joinWaitlist, leaveWaitlist };
}
