// @ts-check

/**
 * Public in-process API of profiles. Other modules call only this.
 * - Phase 20 (ADR 0083): `getCardsFor(viewerId, userIds)`: the cards the VIEWER may see (full,
 *   or the preview of a private profile), in the order asked; the rest are skipped. This replaces
 *   `getCards`, so no caller can skip the decision. `profileViewFor(viewerId, targetId)` and
 *   `profileViewsFor(viewerId, ids)` return `full`, `preview` or `none`.
 * - `getStaffCards(userIds)` / `getStaffCard(userId)`: full cards for staff (admin, safety cases,
 *   lawful requests). Only those callers may use them; a test lists them.
 * - `previewOf(userId)`: the card as a stranger sees it ("see as others see you").
 * - `isActive(userId)`: whether the profile is complete and visible (Phase 8: swipes).
 * - `hide(userId, staff?)`, `unhide(userId, staff?)`: moderation (Phase 10); idempotent, null
 *   without a profile. A staff call passes its audit trail (ADR 0025).
 * - `statusOf(userId)`: `pending`, `active`, `hidden`, or null without a profile (admin view).
 * - Phase 15A: `hide(userId, staff, reason)` takes a reason; `lift(userId, reason)` removes one;
 *   `setPhotosDisabled(userId, photoIds, disabled)` for "disable first".
 * @param {{ getCardsFor: (viewerId: string, ids: readonly string[]) => Promise<unknown[]>, getStaffCards: (ids: readonly string[]) => Promise<unknown[]>, isActive: (userId: string) => Promise<boolean>, hide: (userId: string, staff?: { trail?: import("../../platform/uow.js").AuditTrail, targetId?: string }) => Promise<{ status: string } | null>, unhide: (userId: string, staff?: { trail?: import("../../platform/uow.js").AuditTrail, targetId?: string }) => Promise<{ status: string } | null>, statusOf: (userId: string) => Promise<string | null>, minApprovedPhotos: number }} queries
 */
export function createProfilesApi(queries) {
  const { getCardsFor, getStaffCards, isActive, hide, unhide, statusOf, minApprovedPhotos } =
    queries;
  const extra = /** @type {any} */ (queries);
  return {
    getCardsFor,
    getStaffCards,
    profileViewFor:
      /** @type {(viewerId: string, targetId: string) => Promise<'full' | 'preview' | 'none'>} */ (
        extra.profileViewFor
      ),
    profileViewsFor:
      /** @type {(viewerId: string, ids: readonly string[]) => Promise<Map<string, 'full' | 'preview' | 'none'>>} */ (
        extra.viewsFor
      ),
    namesOf:
      /** @type {(ids: readonly string[]) => Promise<{ userId: string, name: string }[]>} */ (
        extra.namesOf
      ),
    previewOf: /** @type {(userId: string) => Promise<unknown | null>} */ (extra.previewOf),
    isActive,
    hide,
    unhide,
    statusOf,
    /** Phase 20: mode and preview fields for the admin user view. */
    visibilityOf:
      /** @type {(userId: string) => Promise<{ mode: 'public' | 'private' | null, visibleFields: string[], coverChosen: boolean } | null>} */ (
        extra.visibilityOf
      ),
    /** Phase 24: cluster names, college settings and activation for the admin user view. */
    discoveryOf:
      /** @type {(userId: string) => Promise<{ homeCluster: string | null, discoveryCluster: string | null, collegeFilter: string, collegeVisibility: string, activatedAt: string | null } | null>} */ (
        extra.discoveryOf
      ),
    /** Phase 15A: lift one hide reason (a passed verification request). */
    lift: /** @type {(userId: string, reason: string) => Promise<{ status: string } | null>} */ (
      extra.lift
    ),
    /** Phase 15A: the photo ids at card positions (a report names photos by position). */
    photoIdsAt: /** @type {(userId: string, indexes: readonly number[]) => Promise<string[]>} */ (
      extra.photoIdsAt
    ),
    /** Phase 15A: approved photo URLs, for the moderator's eyes only (verification requests). */
    photoUrlsOf: /** @type {(userId: string) => Promise<string[]>} */ (extra.photoUrlsOf),
    /** Phase 15A: disable or restore reported photos at once. */
    setPhotosDisabled:
      /** @type {(userId: string, photoIds: readonly string[], disabled: boolean) => Promise<{ changed: number }>} */ (
        extra.setPhotosDisabled
      ),
    /** Approved photos a profile needs to be shown (client limits, `GET /v1/config`). */
    minApprovedPhotos,
    /** @param {string} userId */
    getStaffCard: async (userId) => (await getStaffCards([userId])).at(0) ?? null,
  };
}
