// @ts-check
import { recordAudit } from '../../../platform/uow.js';
import { MIN_APPROVED_PHOTOS } from '../domain/profile.js';
import { applyChange, requirementsOf } from './changes.js';

/**
 * Moderation of profiles (Phase 10): safety hides a reported profile and staff unhide it.
 * `hidden` keeps the profile out of decks, matches and chats' cards; unhiding returns it to
 * `active` when complete, else `pending`. Both are idempotent and emit `profile.updated.v1`
 * only when the status changes.
 * @param {Pick<import('../ports.js').ProfilesDeps, 'uow' | 'read' | 'cards' | 'clock' | 'media'>} deps
 */
export function makeProfileModeration({ uow, read, cards, clock, media }) {
  /**
   * Hides with a reason, or lifts reasons. A profile stays hidden while any reason remains
   * (Phase 15A): re-verifying a graduation never undoes a report hide.
   * @param {string} userId
   * @param {{ add?: import('../ports.js').HiddenReason, remove?: readonly import('../ports.js').HiddenReason[] }} change
   * @param {import('../../../platform/uow.js').AuditTrail | null} [trail]
   * @param {string} [targetId]  The id shown in the audit log (the public id).
   * @returns {Promise<{ status: string } | null>} null when the user has no profile
   */
  async function setHidden(userId, change, trail = null, targetId = userId) {
    const result = await uow.run((scope) => applyHidden(scope, userId, change, trail, targetId));
    if (result) await cards.invalidate(userId);
    return result;
  }

  /**
   * The same change inside the caller's transaction (event consumers).
   * @param {import('./changes.js').ChangeScope} scope
   * @param {string} userId
   * @param {{ add?: import('../ports.js').HiddenReason, remove?: readonly import('../ports.js').HiddenReason[] }} change
   * @param {import('../../../platform/uow.js').AuditTrail | null} [trail]
   * @param {string} [targetId]
   */
  async function applyHidden({ stores, emit }, userId, change, trail = null, targetId = userId) {
    {
      const profile = await stores.profiles.findForUpdate(userId);
      if (!profile) return null;
      const current = profile.status === 'hidden' ? (profile.hiddenReasons ?? []) : [];
      const reasons = [...new Set([...current, ...(change.add ? [change.add] : [])])].filter(
        (r) => !(change.remove ?? []).includes(r),
      );
      if (profile.status === 'hidden' && reasons.length > 0) {
        if (reasons.join() !== current.join()) {
          await stores.profiles.setHiddenReasons(userId, reasons);
        }
        return { status: profile.status };
      }
      if (profile.status !== 'hidden' && reasons.length === 0) return { status: profile.status };
      if (reasons.length > 0) {
        const next = await applyChange(
          { stores, emit },
          { ...profile, status: 'hidden', hiddenReasons: reasons },
          ['status'],
          clock.now(),
        );
        await recordAudit(emit, trail, { action: 'profile.hide', targetType: 'user', targetId });
        return { status: next.status };
      }
      const status = (await requirementsOf(stores, profile)).length === 0 ? 'active' : 'pending';
      const next = await applyChange(
        { stores, emit },
        { ...profile, status, hiddenReasons: [] },
        ['status'],
        clock.now(),
      );
      await recordAudit(emit, trail, { action: 'profile.unhide', targetType: 'user', targetId });
      return { status: next.status };
    }
  }

  /** Reasons a moderator's unhide lifts: reports. Graduation and verification stay. */
  const STAFF_LIFTS = /** @type {const} */ (['report', 'priority_report']);

  return {
    /**
     * @param {string} userId
     * @param {{ trail?: import('../../../platform/uow.js').AuditTrail, targetId?: string }} [staff]
     *   A staff action: audited in the same transaction (ADR 0025), with `targetId` the public id.
     */
    hide: (
      userId,
      staff = {},
      reason = /** @type {import('../ports.js').HiddenReason} */ ('report'),
    ) => setHidden(userId, { add: reason }, staff.trail ?? null, staff.targetId),
    /**
     * @param {string} userId
     * @param {{ trail?: import('../../../platform/uow.js').AuditTrail, targetId?: string }} [staff]
     */
    unhide: (userId, staff = {}) =>
      setHidden(userId, { remove: STAFF_LIFTS }, staff.trail ?? null, staff.targetId),
    /**
     * Lifts one reason (graduation re-verified, a verification request passed).
     * @param {string} userId @param {import('../ports.js').HiddenReason} reason
     */
    lift: (userId, reason) => setHidden(userId, { remove: [reason] }),
    /**
     * Phase 15A ("disable first"): disables (or, with `disabled` false, restores) a user's
     * reported photos at once. Cards drop them; the cache is cleared.
     * @param {string} userId @param {readonly string[]} photoIds @param {boolean} disabled
     */
    setPhotosDisabled: async (userId, photoIds, disabled) => {
      const changed = await uow.run(({ stores }) =>
        /** @type {any} */ (stores.photos).setDisabled(
          userId,
          photoIds,
          disabled ? clock.now() : null,
        ),
      );
      await cards.invalidate(userId);
      return { changed };
    },
    applyHidden,
    minApprovedPhotos: MIN_APPROVED_PHOTOS,
    /**
     * The photo ids at these positions on the user's card right now (what a reporter saw).
     * @param {string} userId @param {readonly number[]} indexes
     */
    photoIdsAt: async (userId, indexes) => {
      const photos = await read((stores) => stores.photos.approvedForUsers([userId]));
      return indexes.flatMap((i) => {
        const photo = photos.at(i);
        return photo && i >= 0 ? [photo.id] : [];
      });
    },
    /**
     * Phase 15A (verification requests, ADR 0035): the user's approved photos, largest size, for
     * the moderator to look at next to the live face check's best frame. The photos are never
     * compared with a face automatically (owner rule: they need not show a face).
     * @param {string} userId
     * @returns {Promise<string[]>}
     */
    photoUrlsOf: async (userId) => {
      const photos = await read((stores) => stores.photos.approvedForUsers([userId]));
      // Staff see every photo; one kept privately gets a short-lived signed URL (ADR 0082).
      return Promise.all(
        photos.flatMap((p) =>
          p.key1080
            ? [
                p.location === 'private' && media.signedPhotoUrl
                  ? media.signedPhotoUrl(p.key1080)
                  : Promise.resolve(media.photoUrl(p.key1080)),
              ]
            : [],
        ),
      );
    },
    /** @param {string} userId */
    statusOf: async (userId) =>
      (await read((stores) => stores.profiles.find(userId)))?.status ?? null,
    /**
     * Phase 20: a user's mode and preview fields, for staff (admin user panel). No photo data.
     * @param {string} userId
     */
    visibilityOf: async (userId) => {
      const profile = await read((stores) => stores.profiles.find(userId));
      return profile
        ? {
            mode: profile.visibilityMode ?? null,
            visibleFields: profile.visibleFields ?? [],
            coverChosen: (profile.coverPhotoId ?? null) !== null,
          }
        : null;
    },
    /**
     * Phase 24 (ADRs 0113, 0115, 0117): where and whom a user discovers, and their profile
     * state, for staff (admin user panel). Cluster names only; never counts.
     * @param {string} userId
     */
    discoveryOf: async (userId) =>
      read(async (stores) => {
        const profile = await stores.profiles.find(userId);
        if (!profile) return null;
        const name = async (/** @type {string | null | undefined} */ id) =>
          id ? ((await stores.clusters.byId(id))?.name ?? null) : null;
        return {
          homeCluster: await name(profile.clusterId),
          discoveryCluster: profile.discoveryClusterId
            ? await name(profile.discoveryClusterId)
            : null,
          collegeFilter: profile.collegeFilter ?? 'all_colleges',
          collegeVisibility: profile.collegeVisibility ?? 'all_colleges',
          activatedAt: profile.activatedAt ? new Date(profile.activatedAt).toISOString() : null,
        };
      }),
  };
}
