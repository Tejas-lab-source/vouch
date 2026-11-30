// @ts-check

/**
 * Handles `user.banned.v1`: signs the user out everywhere, marks the account banned, and keeps
 * the email HMAC while the ban lasts, so an erased account cannot sign up again (Phase 10).
 * The revocation is announced from inside the inbox transaction (a consumer has no
 * after-commit hook): if the transaction rolls back, the inbox retries and revokes again, so an
 * early marker never outlives a ban that did not happen for longer than one retry (ADR 0031).
 * @param {{ clock: { now: () => Date }, revocations?: import('../ports.js').Revocations }} deps
 * @returns {(payload: { userId: string, banId: string, expiresAt: string | null }, stores: import('../ports.js').IdentityStores) => Promise<void>}
 */
export function makeOnUserBanned({ clock, revocations }) {
  return async ({ userId, banId, expiresAt }, stores) => {
    const families = await stores.sessions.revokeAllForUser(userId, clock.now(), 'banned');
    await revocations?.announce(families, 'banned');
    const user = /** @type {any} */ (await stores.users.findById(userId));
    if (!user) return;
    await stores.bannedEmails.insert({
      banId,
      emailHmac: user.emailHmac,
      expiresAt: expiresAt ? new Date(expiresAt) : null,
    });
    // Phase 15A: a Path 2 account's phone is banned with it (ban evasion by phone).
    const phoneHmac = /** @type {any} */ (user).phoneHmac;
    if (phoneHmac) {
      await stores.bannedPhones.insert({
        banId,
        phoneHmac,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
      });
    }
    if (user.status !== 'deleted') await stores.users.setStatus(userId, 'banned');
  };
}

/**
 * Handles `user.unbanned.v1`: a banned account becomes active again (its sessions stay
 * revoked: the user signs in afresh) and the email record goes.
 * @returns {(payload: { userId: string, banId: string }, stores: import('../ports.js').IdentityStores) => Promise<void>}
 */
export function makeOnUserUnbanned() {
  return async ({ userId, banId }, stores) => {
    await stores.bannedEmails.removeByBan(banId);
    await stores.bannedPhones.removeByBan(banId);
    const user = await stores.users.findById(userId);
    if (user?.status === 'banned') await stores.users.setStatus(userId, 'active');
  };
}

/**
 * Handles `verification.decided.v1`: an approved ID-card review activates a `pending_review`
 * account. A rejection leaves it `pending_review`, so the student can submit again.
 * @returns {(payload: { userId: string, decision: 'approved' | 'rejected' }, stores: import('../ports.js').IdentityStores) => Promise<void>}
 */
export function makeOnVerificationDecided() {
  return async ({ userId, decision }, stores) => {
    if (decision !== 'approved') return;
    const user = await stores.users.findById(userId);
    if (user?.status === 'pending_review') await stores.users.setStatus(userId, 'active');
  };
}
