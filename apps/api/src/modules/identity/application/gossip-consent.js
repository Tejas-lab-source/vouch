// @ts-check
import { GOSSIP_CONSENT_VERSION, ServiceError, userGossipConsentWithdrawn } from '@vouch/contracts';
import { makeSessionGuard } from './sessions.js';

/**
 * Vouch Gossip consent (Phase 19, ADR 0072): its own versioned consent, separate from the
 * privacy notice (which is not bumped). The consent records the gossip text version it was
 * given for. Withdrawing emits an event; the gossip module then ends the posting right (existing
 * posts stay under their normal lifecycle).
 * @param {import('../ports.js').IdentityDeps} deps
 */
export function makeGossipConsent(deps) {
  const { useCase, uow, read, clock, newId, privacyNoticeVersion } = deps;
  const { requireLiveSession } = makeSessionGuard({ read });

  const giveGossipConsent = useCase(
    'identity.giveGossipConsent',
    /** @param {{ textVersion: string }} input */
    async (input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      if (input.textVersion !== GOSSIP_CONSENT_VERSION) {
        throw new ServiceError('VALIDATION_FAILED', {
          message: 'Read the current Vouch Gossip notice and accept it to continue.',
        });
      }
      const consents = await read((stores) => stores.consents.listForUser(userId));
      const given = consents.some(
        (c) =>
          c.purposes.includes('gossip') &&
          c.withdrawnAt === null &&
          c.textVersion === GOSSIP_CONSENT_VERSION,
      );
      if (!given) {
        await uow.run(({ stores }) =>
          stores.consents.insert({
            id: newId(),
            userId,
            noticeVersion: privacyNoticeVersion,
            purposes: ['gossip'],
            at: clock.now(),
            textVersion: GOSSIP_CONSENT_VERSION,
          }),
        );
      }
      return { gossipConsent: /** @type {const} */ (true), textVersion: GOSSIP_CONSENT_VERSION };
    },
  );

  const withdrawGossipConsent = useCase('identity.withdrawGossipConsent', async (_input, ctx) => {
    await requireLiveSession(ctx);
    const userId = /** @type {string} */ (ctx.actor?.userId);
    const at = clock.now();
    await uow.run(async ({ stores, emit }) => {
      await stores.consents.withdrawPurpose(userId, 'gossip', at, newId);
      await emit(userGossipConsentWithdrawn, { userId, withdrawnAt: at.toISOString() });
    });
    return { gossipConsent: /** @type {const} */ (false) };
  });

  return { giveGossipConsent, withdrawGossipConsent };
}

/**
 * Whether the user holds the current Gossip consent (given, not withdrawn, for the current text
 * version); an older text version counts as not given.
 * @param {Pick<import('../ports.js').IdentityDeps, 'read'>} deps
 */
export function makeGossipConsentQuery(deps) {
  return {
    /** @param {string} userId */
    gossipConsentOf: async (userId) =>
      deps.read(async (stores) =>
        (await stores.consents.listForUser(userId)).some(
          (c) =>
            c.purposes.includes('gossip') &&
            c.withdrawnAt === null &&
            c.textVersion === GOSSIP_CONSENT_VERSION,
        ),
      ),
  };
}
