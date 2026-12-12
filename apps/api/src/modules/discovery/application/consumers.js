// @ts-check

/** Profile changes that can change who someone should see: rebuilt at once. */
export const ELIGIBILITY_FIELDS = new Set([
  'gender',
  'interestedIn',
  'ageRange',
  'status',
  'photos',
  'onlyMyCollege',
  // Phase 24 (ADR 0120): a hard filter and the intent match used to wait for the next refill.
  'lookingFor',
  'dealbreakers',
  // Phase 24 (ADRs 0113, 0115): where and whom the student discovers.
  'discoveryCluster',
  'collegeFilter',
  'collegeVisibility',
]);

/** Phase 24 (ADR 0120): changes that only reorder a deck: one coalesced, low-priority rebuild. */
export const TUNING_FIELDS = new Set(['interests', 'lifestyle', 'languages', 'relationshipStyle']);

/**
 * Event consumers. Decks are disposable Redis state, so these only edit or rebuild decks.
 * @param {Pick<import('../ports.js').DiscoveryDeps, 'decks' | 'builds'>} deps
 */
export function makeDiscoveryConsumers({ decks, builds }) {
  /** @param {string} a @param {string} b */
  const removePair = async (a, b) => {
    await Promise.all([decks.remove(a, b), decks.remove(b, a)]);
  };
  return {
    /** `user.blocked.v1`: neither sees the other again (read time re-checks too). */
    onUserBlocked: async (/** @type {{ blockerId: string, blockedId: string }} */ p) =>
      removePair(p.blockerId, p.blockedId),
    /** `match.created.v1` (Phase 8): matched people leave each other's decks. */
    onMatchCreated: async (/** @type {{ userLow: string, userHigh: string }} */ p) =>
      removePair(p.userLow, p.userHigh),
    /**
     * `profile.updated.v1`: a change to who the user is or wants rebuilds their own deck; a
     * profile that stops being active loses its deck. Other people's decks drop the user at
     * read time (cards are only hydrated for active profiles).
     * @param {{ userId: string, status: string, changed: string[] }} p
     */
    onProfileUpdated: async (p) => {
      if (p.status !== 'active') return decks.drop(p.userId);
      if (p.changed.some((field) => ELIGIBILITY_FIELDS.has(field))) {
        await builds.enqueueBuild(p.userId, 'eligibility_changed');
      } else if (p.changed.some((field) => TUNING_FIELDS.has(field))) {
        await builds.enqueueBuild(p.userId, 'profile_tuned');
      }
      return undefined;
    },
    /**
     * `discovery.settings_changed.v1` (Phase 24, ADR 0114): the deck built for the old settings
     * is dropped and no build for an older version may be written; a new build is queued.
     * @param {{ userId: string, version: number }} p
     */
    onSettingsChanged: async (p) => {
      await decks.invalidate(p.userId, p.version);
      await builds.enqueueBuild(p.userId, 'settings_changed');
    },
    /**
     * `profile.onboarded.v1` (Phase 16, ADR 0053): the first deck is built now, so it is
     * ready before the student reaches Discover.
     */
    onProfileOnboarded: async (/** @type {{ userId: string }} */ p) =>
      builds.enqueueBuild(p.userId, 'initial'),
    /** `photo.approved.v1`: the user may have just become showable; rebuild (deduplicated). */
    onPhotoApproved: async (/** @type {{ userId: string }} */ p) =>
      builds.enqueueBuild(p.userId, 'eligibility_changed'),
  };
}
