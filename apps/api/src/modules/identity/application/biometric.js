// @ts-check
import { ServiceError, userBiometricWithdrawn } from '@vouch/contracts';
import { makeSessionGuard } from './sessions.js';

/**
 * Biometric consent (Phase 15A, ADRs 0032 and 0035): a separate, recorded consent for the
 * short live face check. Path 2 sign-ups give it at sign-up; anyone a moderator asks for a
 * face check gives it here first.
 * @param {import('../ports.js').IdentityDeps} deps
 */
export function makeBiometricConsent(deps) {
  const { useCase, uow, read, clock, newId, privacyNoticeVersion } = deps;
  const { requireLiveSession } = makeSessionGuard({ read });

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

  /**
   * Withdraws the biometric consent (owner decision: a warning first, in the app). Safety then
   * deletes the face template, reference photo and face checks. A student-ID account goes back
   * to pending review and is signed out everywhere, to verify again.
   */
  const withdrawBiometricConsent = useCase(
    'identity.withdrawBiometricConsent',
    async (_input, ctx) => {
      await requireLiveSession(ctx);
      const userId = /** @type {string} */ (ctx.actor?.userId);
      const at = clock.now();
      /** @type {string[]} */
      let revoked = [];
      const reverify = await uow.run(async ({ stores, emit }) => {
        await stores.consents.withdrawPurpose(userId, 'biometric', at, newId);
        const user = await stores.users.findById(userId);
        const toReview =
          (user?.verificationMethod ?? 'college_email') === 'id_card' && user?.status === 'active';
        if (toReview) {
          await stores.users.setStatus(userId, 'pending_review');
          revoked = await stores.sessions.revokeAllForUser(userId, at, 'reverify');
        }
        await emit(userBiometricWithdrawn, {
          userId,
          reverify: toReview,
          withdrawnAt: at.toISOString(),
        });
        return toReview;
      });
      if (revoked.length > 0) await deps.revocations?.announce(revoked, 'reverify');
      return { biometricConsent: /** @type {const} */ (false), reverify };
    },
  );

  return { giveBiometricConsent, withdrawBiometricConsent };
}
