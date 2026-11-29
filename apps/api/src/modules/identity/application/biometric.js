// @ts-check
import { ServiceError } from '@vouch/contracts';

/**
 * Biometric consent (Phase 15A, ADRs 0032 and 0035): a separate, recorded consent for the
 * short live face check. Path 2 sign-ups give it at sign-up; anyone a moderator asks for a
 * face check gives it here first.
 * @param {import('../ports.js').IdentityDeps} deps
 */
export function makeBiometricConsent(deps) {
  const { useCase, uow, read, clock, newId, privacyNoticeVersion } = deps;

  const giveBiometricConsent = useCase(
    'identity.giveBiometricConsent',
    /** @param {{ noticeVersion: string }} input */
    async (input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      if (input.noticeVersion !== privacyNoticeVersion) {
        throw new ServiceError('VALIDATION_FAILED', {
          message: 'Accept the current privacy notice to continue.',
        });
      }
      const consents = await read((stores) => stores.consents.listForUser(userId));
      const given = consents.some(
        (c) => c.purposes.includes('biometric') && c.withdrawnAt === null,
      );
      if (!given) {
        await uow.run(({ stores }) =>
          stores.consents.insert({
            id: newId(),
            userId,
            noticeVersion: input.noticeVersion,
            purposes: ['biometric'],
            at: clock.now(),
          }),
        );
      }
      return { biometricConsent: /** @type {const} */ (true) };
    },
  );

  return { giveBiometricConsent };
}
