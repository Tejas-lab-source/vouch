// @ts-check
import { ServiceError, userDeleted } from '@vouch/contracts';
import { ERASURE_DELAY_MS } from '../domain/session.js';

/**
 * Legal holds and contact data for lawful requests (Phase 15A, ADR 0036). Used through
 * identity's API by the admin module's lawful-request tool only; every decryption is logged.
 * @param {import('../ports.js').IdentityDeps} deps
 */
export function makeLegal({ uow, read, clock, newId, pii }) {
  /**
   * @param {string} userId
   * @param {{ reason: string, reference: string | null, staffId: string }} hold
   */
  async function placeHold(userId, { reason, reference, staffId }) {
    const id = newId();
    await uow.run(async ({ stores }) => {
      const user = await stores.users.findById(userId);
      if (!user) throw new ServiceError('NOT_FOUND');
      await stores.legalHolds.insert({
        id,
        userId,
        reason,
        reference,
        placedBy: staffId,
        at: clock.now(),
      });
    });
    return { holdId: id };
  }

  /**
   * Releases a hold. When it was the last one and the account was deleted meanwhile, the
   * deferred erasure starts now (`user.deleted.v1`).
   * @param {string} holdId @param {string} staffId
   */
  async function releaseHold(holdId, staffId) {
    return uow.run(async ({ stores, emit }) => {
      const now = clock.now();
      const userId = await stores.legalHolds.release(holdId, staffId, now);
      if (!userId) throw new ServiceError('NOT_FOUND', { message: 'No active hold with this id.' });
      const remaining = await stores.legalHolds.active(userId);
      const user = /** @type {any} */ (await stores.users.findById(userId));
      let erasureStarted = false;
      if (remaining.length === 0 && user?.status === 'deleted' && user.erasureDeferredAt) {
        await stores.users.setErasureDeferred(userId, null);
        await emit(userDeleted, {
          userId,
          deletedAt: (user.deletedAt ?? now).toISOString(),
          eraseBy: new Date(now.getTime() + ERASURE_DELAY_MS).toISOString(),
        });
        erasureStarted = true;
      }
      return { userId, erasureStarted };
    });
  }

  /** @param {string} userId */
  const activeHolds = (userId) => read((stores) => stores.legalHolds.active(userId));

  /**
   * The account's contact data, decrypted for a lawful request and logged in the same
   * transaction. A deleted account's data comes from the retained copy, while it is kept.
   * @param {string} userId @param {{ staffId: string, reference: string }} log
   */
  async function contactsFor(userId, { staffId, reference }) {
    return uow.run(async ({ stores }) => {
      const user = /** @type {any} */ (await stores.users.findById(userId));
      if (!user) return null;
      const retained =
        user.emailEnc || user.phoneEnc ? null : await stores.retainedContacts.find(userId);
      const at = clock.now();
      /** @param {Buffer | null | undefined} sealed @param {'email' | 'phone'} kind */
      const open = async (sealed, kind) => {
        if (!sealed) return null;
        await stores.piiAccess.log({
          subjectId: userId,
          kind,
          purpose: 'lawful_request',
          actorType: 'staff',
          actorId: staffId,
          reference,
          at,
        });
        return pii.open(sealed, `identity.${kind}:${userId}`).toString('utf8');
      };
      return {
        email: await open(user.emailEnc ?? retained?.emailEnc, 'email'),
        phone: await open(user.phoneEnc ?? retained?.phoneEnc, 'phone'),
        status: /** @type {string} */ (user.status),
        createdAt: new Date(user.createdAt).toISOString(),
        deletedAt: user.deletedAt ? new Date(user.deletedAt).toISOString() : null,
      };
    });
  }

  return { placeHold, releaseHold, activeHolds, contactsFor };
}
