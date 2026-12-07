// @ts-check
/**
 * The photo move job and its safety nets (Phase 20, ADR 0082).
 * @param {import('../ports.js').ProfilesDeps} deps
 * @param {{ reconcile: (userId: string) => Promise<{ moves: boolean }> }} privacy
 */
export function makeVisibilityJobs(deps, privacy) {
  const { uow, read, cards, media, clock } = deps;
  const batch = deps.privacySettings?.moveBatch ?? 50;
  const movedKey = /** @type {(key: string, target: 'public' | 'private') => string} */ (
    deps.movedKey
  );

  /**
   * Moves one photo to its target location: copy both variants to new keys, switch the row,
   * delete the old objects, purge the CDN for old public URLs. Idempotent at every step.
   * @param {import('../ports.js').PhotoRecord} photo
   * @returns {Promise<boolean>} whether the photo moved
   */
  async function movePhoto(photo) {
    const target = photo.targetLocation ?? 'public';
    if (!photo.key1080 || !photo.key400 || (photo.location ?? 'public') === target) return false;
    const next = {
      w1080: movedKey(photo.key1080, target),
      w400: movedKey(photo.key400, target),
    };
    await media.copyPhoto?.({ from: photo.key1080, to: next.w1080 });
    await media.copyPhoto?.({ from: photo.key400, to: next.w400 });
    const switched = await uow.run(async ({ stores }) => {
      const row = await stores.photos.findForUpdate(photo.id);
      if (
        !row ||
        row.status !== 'approved' ||
        (row.targetLocation ?? 'public') !== target ||
        row.key1080 !== photo.key1080
      ) {
        return false;
      }
      await stores.photos.setLocation(photo.id, target, next, clock.now());
      return true;
    });
    if (!switched) {
      await media.deleteObjects([next.w1080, next.w400]);
      return false;
    }
    // From here the row points at the new objects: the cache must not keep the old URLs.
    await cards.invalidate(photo.userId);
    const old = [photo.key1080, photo.key400];
    await media.deleteObjects(old);
    if ((photo.location ?? 'public') === 'public') await media.purgeCdn?.(old);
    return true;
  }

  /**
   * `profiles.photoVisibility`: keep the cover and hide reason true, then move what must move.
   * @param {{ userId: string }} input
   */
  async function photoVisibility({ userId }) {
    const { moves } = await privacy.reconcile(userId);
    const photos = await read((stores) => stores.photos.listForUser(userId));
    const pending = photos.filter(
      (p) => p.status === 'approved' && (p.location ?? 'public') !== (p.targetLocation ?? 'public'),
    );
    let moved = 0;
    for (const photo of pending) {
      try {
        if (await movePhoto(photo)) moved += 1;
      } catch (err) {
        deps.metrics?.count(
          'vouch_profile_privacy_move_failures_total',
          'Photo moves that failed (they are retried).',
          {},
        );
        throw err;
      }
    }
    if (moved > 0)
      deps.metrics?.count(
        'vouch_profile_privacy_moves_total',
        'Photos moved between public and private storage.',
        {},
        moved,
      );
    await cards.invalidate(userId);
    return { moved, moves };
  }

  /** `profiles.privacyTick`: pick up moves whose job was lost, and publish the lag gauges. */
  async function tick() {
    const pending = await read((stores) => stores.photos.pendingMoves(batch));
    const users = [...new Set(pending.map((p) => p.userId))];
    for (const userId of users) deps.enqueueReconcile?.(userId);
    deps.metrics?.setGauge(
      'vouch_profile_privacy_pending_moves',
      'Approved photos whose storage location is not yet the wanted one.',
      {},
      pending.length,
    );
    return { queued: users.length };
  }

  /**
   * `profiles.privacyNightly`: a hidden photo of a private profile must not be under the public
   * prefix a long time after it was made hidden. The gauge is the alert (ADR 0082).
   */
  async function nightly() {
    const publicHidden = await read((stores) => stores.photos.publicHiddenCount());
    deps.metrics?.setGauge(
      'vouch_profile_privacy_public_hidden_photos',
      'Photos of private profiles still stored under the public prefix after the move should have finished.',
      {},
      publicHidden,
    );
    const modes = await read((stores) => stores.photos.modeCounts());
    for (const [mode, count] of Object.entries(modes)) {
      deps.metrics?.setGauge(
        'vouch_profile_privacy_profiles',
        'Profiles by visibility mode (unchosen = not yet chosen).',
        { mode },
        count,
      );
    }
    const tickResult = await tick();
    return { publicHidden, ...tickResult };
  }

  return { photoVisibility, tick, nightly, movePhoto };
}
