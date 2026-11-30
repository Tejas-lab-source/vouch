// @ts-check
import { ServiceError } from '@vouch/contracts';

const HOUR = 3600 * 1000;

/**
 * "This wasn't me" from a login alert (Phase 15A, ADR 0031): the single-use link signs the
 * account out everywhere and marks it for re-verification. An unknown, used or expired link
 * gets the same answer, so the link says nothing about whose account it was.
 * @param {import('../ports.js').IdentityDeps} deps
 */
export function makeSecurityNotMe({ useCase, uow, crypto, clock, rateLimiter, revocations }) {
  return useCase(
    'identity.securityNotMe',
    /** @param {{ token: string }} input */
    async (input, ctx) => {
      await rateLimiter.hit(
        [{ key: `identity:not-me:ip:${ctx.ip ?? 'unknown'}`, max: 20, windowMs: HOUR }],
        { failClosed: true },
      );
      const now = clock.now();
      const families = await uow.run(async ({ stores }) => {
        const action = await stores.securityActions.findByTokenHashForUpdate(
          crypto.hashToken(input.token),
        );
        if (!action || action.kind !== 'not_me' || action.usedAt || action.expiresAt <= now) {
          return null;
        }
        await stores.securityActions.markUsed(action.id, now);
        await stores.users.setSecurityReverify(action.userId, now);
        return stores.sessions.revokeAllForUser(action.userId, now, 'security');
      });
      if (!families) throw new ServiceError('SECURITY_LINK_INVALID');
      await revocations.announce(families, 'security');
      return { signedOut: /** @type {const} */ (true) };
    },
    { authz: 'public' },
  );
}
