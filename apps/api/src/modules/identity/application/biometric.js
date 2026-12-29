// @ts-check
import { ServiceError, userBiometricWithdrawn } from '@vouch/contracts';
import { makeSessionGuard, studentVerifiedOf } from './sessions.js';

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
   * deletes the face template, reference photo and face checks. A student-ID or (Phase 30) face
   * account goes back to pending review and is signed out everywhere, to verify again.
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
        // Phase 30: a face account rests on its face check alone, so it goes back too.
        const method = user?.verificationMethod ?? 'college_email';
        const toReview = (method === 'id_card' || method === 'face') && user?.status === 'active';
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

  /**
   * Phase 15B (owner decision D10): the latest privacy notice the user agreed to. A user whose
   * latest consent names an older notice is asked again at the next sign-in.
   * @param {string} userId
   */
  async function noticeConsentOf(userId) {
    const consents = await read((stores) => stores.consents.listForUser(userId));
    // The sign-up consent (any purposes besides the separate biometric one).
    const notice = consents.filter(
      (c) => c.withdrawnAt === null && c.purposes.some((p) => p !== 'biometric' && p !== 'radar'),
    );
    const latest = notice.at(-1) ?? null;
    const accepted = latest?.noticeVersion ?? null;
    return {
      current: privacyNoticeVersion,
      accepted,
      needed: accepted !== privacyNoticeVersion,
      purposes: latest
        ? latest.purposes.filter((p) => p !== 'biometric' && p !== 'radar')
        : ['matching'],
    };
  }

  /** @param {Awaited<ReturnType<typeof noticeConsentOf>>} state */
  const view = ({ current, accepted, needed }) => ({ current, accepted, needed });

  const getNoticeConsent = useCase('identity.getNoticeConsent', async (_input, ctx) =>
    view(await noticeConsentOf(/** @type {string} */ (ctx.actor?.userId))),
  );

  const acceptNotice = useCase(
    'identity.acceptNotice',
    /** @param {{ noticeVersion: string }} input */
    async (input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      if (input.noticeVersion !== privacyNoticeVersion) {
        throw new ServiceError('VALIDATION_FAILED', {
          message: 'Accept the current privacy notice to continue.',
        });
      }
      const state = await noticeConsentOf(userId);
      if (state.needed) {
        // The same purposes as before, under the new notice (the old record stays as proof).
        await uow.run(({ stores }) =>
          stores.consents.insert({
            id: newId(),
            userId,
            noticeVersion: input.noticeVersion,
            purposes: state.purposes,
            at: clock.now(),
          }),
        );
      }
      return view(await noticeConsentOf(userId));
    },
  );

  /**
   * Phase 30 (ADR 0141): the caller's student status, from the server rule.
   */
  const getStudentStatus = useCase('identity.getStudentStatus', async (_input, ctx) => {
    const userId = /** @type {string} */ (ctx.actor?.userId);
    const user = await deps.read((stores) => stores.users.findById(userId));
    if (!user) throw new ServiceError('UNAUTHENTICATED');
    const verified = studentVerifiedOf(user);
    return {
      studentVerified: verified,
      verificationMethod: user.verificationMethod ?? 'college_email',
      action: verified || user.verificationMethod !== 'face' ? null : 'upload_student_id',
    };
  });

  return {
    giveBiometricConsent,
    withdrawBiometricConsent,
    getNoticeConsent,
    acceptNotice,
    getStudentStatus,
  };
}
