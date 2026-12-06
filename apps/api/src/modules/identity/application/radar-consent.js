// @ts-check
import { RADAR_CONSENT_VERSION, ServiceError, userRadarConsentWithdrawn } from '@vouch/contracts';
import { makeSessionGuard } from './sessions.js';

/**
 * Vouch Radar consent (Phase 18, ADR 0070): its own versioned consent, separate from the
 * privacy notice (which is not bumped). The consent records the radar text version it was
 * given for. Withdrawing emits an event; the radar module then deletes the user's live
 * position, settings and private zones.
 * @param {import('../ports.js').IdentityDeps} deps
 */
export function makeRadarConsent(deps) {
  const { useCase, uow, read, clock, newId, privacyNoticeVersion } = deps;
  const { requireLiveSession } = makeSessionGuard({ read });

  const giveRadarConsent = useCase(
    'identity.giveRadarConsent',
    /** @param {{ textVersion: string }} input */
    async (input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      if (input.textVersion !== RADAR_CONSENT_VERSION) {
        throw new ServiceError('VALIDATION_FAILED', {
          message: 'Read the current Vouch Radar notice and accept it to continue.',
        });
      }
      const consents = await read((stores) => stores.consents.listForUser(userId));
      const given = consents.some(
        (c) =>
          c.purposes.includes('radar') &&
          c.withdrawnAt === null &&
          c.textVersion === RADAR_CONSENT_VERSION,
      );
      if (!given) {
        await uow.run(({ stores }) =>
          stores.consents.insert({
            id: newId(),
            userId,
            noticeVersion: privacyNoticeVersion,
            purposes: ['radar'],
            at: clock.now(),
            textVersion: RADAR_CONSENT_VERSION,
          }),
        );
      }
      return { radarConsent: /** @type {const} */ (true), textVersion: RADAR_CONSENT_VERSION };
    },
  );

  const withdrawRadarConsent = useCase('identity.withdrawRadarConsent', async (_input, ctx) => {
    await requireLiveSession(ctx);
    const userId = /** @type {string} */ (ctx.actor?.userId);
    const at = clock.now();
    await uow.run(async ({ stores, emit }) => {
      await stores.consents.withdrawPurpose(userId, 'radar', at, newId);
      await emit(userRadarConsentWithdrawn, { userId, withdrawnAt: at.toISOString() });
    });
    return { radarConsent: /** @type {const} */ (false) };
  });

  return { giveRadarConsent, withdrawRadarConsent };
}

/**
 * Whether the user holds the current Radar consent (given, not withdrawn, for the current text
 * version); an older text version counts as not given.
 * @param {Pick<import('../ports.js').IdentityDeps, 'read'>} deps
 */
export function makeRadarConsentQuery(deps) {
  return {
    /** @param {string} userId */
    radarConsentOf: async (userId) =>
      deps.read(async (stores) =>
        (await stores.consents.listForUser(userId)).some(
          (c) =>
            c.purposes.includes('radar') &&
            c.withdrawnAt === null &&
            c.textVersion === RADAR_CONSENT_VERSION,
        ),
      ),
  };
}
