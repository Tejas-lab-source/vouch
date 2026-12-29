// @ts-check

/**
 * Handles `user.banned.v1`: signs the user out everywhere, marks the account banned, and keeps
 * the email HMAC while the ban lasts (for good when the ban is permanent), so the email can
 * neither sign in nor sign up again, even after the account is deleted (Phase 10).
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
    // A deleted account's email and phone HMACs are on the list of deleted accounts: a ban
    // decided after the deletion still blocks that email (and phone) from signing up again.
    const deleted = await stores.deletedAccounts.findByUser(userId);
    if (!user && !deleted) return;
    const emailHmac = user?.emailHmac ?? deleted?.emailHmac ?? null;
    if (emailHmac) {
      await stores.bannedEmails.insert({
        banId,
        emailHmac,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
      });
      // The person deleted the banned account and signed up again with the same email: that
      // new account is signed out too, and the banned email cannot sign in again.
      if (!user || user.status === 'deleted') {
        const again = await stores.users.findByEmailHmac(emailHmac);
        if (again && again.id !== userId) {
          const more = await stores.sessions.revokeAllForUser(again.id, clock.now(), 'banned');
          await revocations?.announce(more, 'banned');
        }
      }
    }
    // Phase 15A: a Path 2 account's phone is banned with it (ban evasion by phone).
    const phoneHmac = user?.phoneHmac ?? deleted?.phoneHmac ?? null;
    if (phoneHmac) {
      await stores.bannedPhones.insert({
        banId,
        phoneHmac,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
      });
    }
    if (user && user.status !== 'deleted') await stores.users.setStatus(userId, 'banned');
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
    if (user?.status !== 'banned') return;
    // Phase 30 (owner decision 8): the face template went with the ban, so a face account
    // redoes the live face check before it is active again.
    await stores.users.setStatus(
      userId,
      user.verificationMethod === 'face' ? 'pending_review' : 'active',
    );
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

/**
 * Handles `verification.student_confirmed.v1` (Phase 30, ADR 0141, A3): a moderator approved a
 * face account's student ID and confirmed its college. The method becomes `id_card` and the
 * college is the confirmed one. Idempotent; an account no longer `face` is left alone.
 * @returns {(payload: { userId: string, collegeId: string }, stores: import('../ports.js').IdentityStores) => Promise<void>}
 */
export function makeOnStudentConfirmed() {
  return async ({ userId, collegeId }, stores) => {
    const user = await stores.users.findById(userId);
    if (user?.verificationMethod === 'face') await stores.users.confirmStudent(userId, collegeId);
  };
}

/**
 * Handles `verification.face_passed.v1` (Phase 30, ADR 0140): a `pending_review` face account
 * whose live face check passed automatically becomes active. Idempotent (a replay finds it
 * active); any other account is left alone, so the event can never change a method or reach an
 * account that is banned or deleted.
 * @returns {(payload: { userId: string }, stores: import('../ports.js').IdentityStores) => Promise<void>}
 */
export function makeOnFacePassed() {
  return async ({ userId }, stores) => {
    const user = await stores.users.findById(userId);
    if (user?.status === 'pending_review' && user.verificationMethod === 'face') {
      await stores.users.setStatus(userId, 'active');
    }
  };
}
