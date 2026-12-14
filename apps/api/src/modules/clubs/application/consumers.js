// @ts-check
import { fitsClubCover } from '../domain/images.js';

/** The photo purposes clubs records (Phase 26 follow-up: covers too). */
const CLUB_IMAGE_PURPOSES = new Set(['post_image', 'club_logo', 'club_cover']);

/**
 * Event consumers of the clubs module (Phase 15B, ADR 0043). Access ends at once on a ban,
 * deletion (or deferred erasure) and a lapsed graduation; approved images are recorded, and a
 * club's logo is set when it is approved. Phase 26 follow-up: a logo or cover a club admin chose
 * replaces the shown one once it passes (a cover also needs its banner shape). Each runs in the
 * consumer's transaction.
 * @param {any} deps
 * @param {ReturnType<typeof import('./access.js').makeAccess>} access
 * @param {{ onImage?: (scope: any, image: any) => Promise<void>, onUserGone?: (scope: any, userId: string) => Promise<void> }} [hooks]
 */
export function makeClubConsumers(deps, access, hooks = {}) {
  const { storesFor, clock } = deps;

  /** @param {{ tx: any, emit: (e: any, p: any) => Promise<unknown> }} context */
  const scopeOf = (context) => ({ stores: storesFor(context.tx), emit: context.emit });

  return {
    /** `user.banned.v1`: club access ends now. @param {{ userId: string }} payload @param {any} context */
    async onUserBanned({ userId }, context) {
      await access.endAccessOf(userId, 'banned', scopeOf(context));
    },
    /**
     * `user.erasure_deferred.v1`: the account was deleted under a legal hold. Club access ends
     * now; nothing is erased until `user.deleted.v1` follows (ADR 0036).
     * @param {{ userId: string }} payload @param {any} context
     */
    async onErasureDeferred({ userId }, context) {
      await access.endAccessOf(userId, 'deleted', scopeOf(context));
    },
    /**
     * `user.deleted.v1`: club access ends now; the user's own records go; their posts stay as
     * the club's without the link to them (ADR 0044).
     * @param {{ userId: string }} payload @param {any} context
     */
    async onUserGone({ userId }, context) {
      const scope = scopeOf(context);
      await access.endAccessOf(userId, 'deleted', scope);
      const proofs = await scope.stores.requests.eraseUser(userId);
      const keys = proofs.flatMap((/** @type {any} */ r) => (r.proofKey ? [r.proofKey] : []));
      if (keys.length > 0) await deps.media.privateObjects.remove(keys);
      await scope.stores.guidelines.erase(userId);
      await scope.stores.mutes.erase(userId);
      await hooks.onUserGone?.(scope, userId);
    },
    /**
     * `user.graduation_changed.v1`: a lapsed graduation ends club access (the student can
     * still read the feed).
     * @param {{ userId: string, status: string }} payload @param {any} context
     */
    async onGraduationChanged({ userId, status }, context) {
      if (status === 'lapsed') await access.endAccessOf(userId, 'graduation', scopeOf(context));
    },
    /**
     * `photo.approved.v1` / `photo.rejected.v1` for club images: recorded by upload id (a post
     * or club may come later), and a club's pending logo is set.
     * @param {any} payload @param {'approved' | 'rejected'} received @param {any} context
     */
    async onClubImage(payload, received, context) {
      if (!CLUB_IMAGE_PURPOSES.has(payload.purpose)) return;
      const scope = scopeOf(context);
      // The same lock a new post (or a page edit) takes on its uploads, so neither misses the other.
      await scope.stores.postImages.lock([payload.uploadId]);
      // A cover that passed the photo check but is not a banner (2:1 to 4:1, 900 px wide) is
      // refused like a rejected one: it is never shown.
      const status =
        received === 'approved' && payload.purpose === 'club_cover' && !fitsClubCover(payload.meta)
          ? 'rejected'
          : received;
      const image = {
        uploadId: payload.uploadId,
        purpose: payload.purpose,
        status,
        key400: status === 'approved' ? payload.keys.w400 : null,
        key1080: status === 'approved' ? payload.keys.w1080 : null,
        meta: status === 'approved' ? (payload.meta ?? null) : null,
        at: clock.now(),
      };
      await scope.stores.images.record(image);
      if (payload.purpose === 'club_logo' && status === 'approved') {
        await scope.stores.clubs.setLogo(payload.uploadId, {
          key400: image.key400,
          key1080: image.key1080,
        });
      }
      // Phase 26 follow-up: a page image a club admin chose. Approved → shown (the replaced one
      // is released by the daily tick); refused → the page keeps what it shows.
      if (payload.purpose === 'club_logo' || payload.purpose === 'club_cover') {
        const kind = payload.purpose === 'club_logo' ? 'logo' : 'cover';
        for (const club of await scope.stores.clubs.waitingFor(kind, payload.uploadId)) {
          if (status === 'approved') {
            await scope.stores.clubs.setImage(club.id, kind, {
              uploadId: payload.uploadId,
              key400: image.key400,
              key1080: image.key1080,
            });
          } else {
            await scope.stores.clubs.setPending(club.id, kind, null);
          }
        }
      }
      await hooks.onImage?.(scope, image);
    },
  };
}
