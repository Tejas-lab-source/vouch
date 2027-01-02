// @ts-check
import { cardView, firstNameOf, ownProfileView, previewCardView, SIGN_MARK } from './views.js';
import { signedLookup } from './signing.js';
import { pickCover } from '../domain/privacy.js';

/** Phase 30 (ADR 0142): what a face-verified account's card says instead of a college. */
export const FACE_VERIFIED_LABEL = 'Face verified';

/** The pipeline profiles owns: other modules add card fields without editing profiles. */
export const CARD_FIELDS_PIPELINE = 'profiles.cardFields';

/**
 * Photos of a profile that may be its cover (ADR 0081): approved, not disabled, and a photo of the
 * account's own verified face. The cover is always kept in public storage.
 * @param {readonly import('../ports.js').PhotoRecord[]} photos
 */
export const coverCandidates = (photos) =>
  photos.filter(
    (p) =>
      p.status === 'approved' &&
      !p.disabled &&
      p.faceMatch === 'match' &&
      p.key1080 &&
      p.key400 &&
      (p.location ?? 'public') === 'public',
  );

/**
 * Profile cards, one decision per person per viewer (ADR 0083).
 * - `getCardsFor(viewerId, ids)`: the card the viewer is allowed to see, in the order asked;
 *   people the viewer may not see are skipped.
 * - `getStaffCards(ids)`: full cards for staff, audited by the caller.
 * Redis keeps both variants per person, `profiles:card:v2:{userId}`, an hour, with keys and
 * locations only: signed URLs are made when a response is built (ADR 0082, 0084).
 * The `profiles.cardFields` chain runs on every read, after the cache.
 * @param {import('../ports.js').ProfilesDeps} deps
 */
export function makeCardQueries(deps) {
  const { read, identity, media, cards, pipelines, clock } = deps;
  /** @param {string} key */
  const signed = (key) => (media.signedPhotoUrl ? media.signedPhotoUrl(key) : Promise.resolve(''));

  /**
   * Turns the `sign:` markers of a full card into short-lived URLs.
   * @param {any} card
   */
  async function withSignedUrls(card) {
    /** @param {string} url */
    const resolve = (url) =>
      url.startsWith(SIGN_MARK) ? signed(url.slice(SIGN_MARK.length)) : url;
    deps.metrics?.count(
      'vouch_profile_privacy_signed_urls_total',
      'Presigned GET URLs issued for private photos.',
      {},
      card.photos.length * 2,
    );
    const photos = await Promise.all(
      card.photos.map(async (/** @type {{ w400: string, w1080: string }} */ p) => ({
        w400: await resolve(p.w400),
        w1080: await resolve(p.w1080),
      })),
    );
    return { ...card, photos };
  }

  /**
   * Both variants for each active profile that can be shown.
   * @param {readonly string[]} userIds
   * @returns {Promise<Map<string, import('../ports.js').CardEntry>>}
   */
  async function build(userIds) {
    /** @type {Map<string, import('../ports.js').CardEntry>} */
    const built = new Map();
    if (userIds.length === 0) return built;
    const [data, users] = await Promise.all([
      read(async (stores) => {
        const profiles = await stores.profiles.findActiveMany(userIds);
        const ids = profiles.map((p) => p.userId);
        return {
          profiles,
          photos: await stores.photos.approvedForUsers(ids),
          sections: await stores.sections.listForUsers(ids),
          colleges: await stores.colleges.byIds([...new Set(profiles.map((p) => p.collegeId))]),
        };
      }),
      identity.getUsersByIds(userIds),
    ]);
    const publicIds = new Map(users.map((u) => [u.id, u.publicId]));
    const methods = new Map(users.map((u) => [u.id, u.verificationMethod ?? 'college_email']));
    const collegeNames = new Map(data.colleges.map((c) => [c.id, c.name]));
    const shortNames = new Map(data.colleges.map((c) => [c.id, c.shortName ?? null]));
    const now = clock.now();
    for (const profile of data.profiles) {
      const publicId = publicIds.get(profile.userId);
      const method = methods.get(profile.userId);
      // Phase 30 (D4, A3, ADR 0142): a face-verified account's college is only claimed, so it
      // is never shown: the card carries the neutral "Face verified" label and no short name
      // (no college chip). Apps from 1.1.0 show the "Face verified" badge.
      const face = method === 'face';
      const collegeName = face ? FACE_VERIFIED_LABEL : collegeNames.get(profile.collegeId);
      if (!publicId || !collegeName) continue;
      const photos = data.photos.filter((p) => p.userId === profile.userId);
      const full = cardView({
        profile,
        publicId,
        collegeName,
        collegeShortName: face ? null : (shortNames.get(profile.collegeId) ?? null),
        verification: method === 'college_email' ? 'college' : face ? 'face' : 'id',
        photos,
        sections: data.sections.filter((s) => s.userId === profile.userId),
        url: media.photoUrl,
        now,
      });
      if (!full) continue;
      // Not chosen yet counts as private: the safer reading (ADR 0080).
      const mode = profile.visibilityMode === 'public' ? 'public' : 'private';
      if (mode === 'public') {
        built.set(profile.userId, { mode, full, preview: null, cover: null });
        continue;
      }
      const coverId = pickCover(coverCandidates(photos), profile.coverPhotoId);
      const cover = photos.find((p) => p.id === coverId);
      const preview =
        cover?.key400 && cover.key1080
          ? previewCardView({
              full,
              cover: { w400: media.photoUrl(cover.key400), w1080: media.photoUrl(cover.key1080) },
              visible: profile.visibleFields ?? [],
              profile,
              lockedPhotos: Math.max(0, photos.filter((p) => p.id !== coverId).length),
            })
          : null;
      built.set(profile.userId, {
        mode,
        full: { ...full, view: 'full' },
        preview,
        cover: coverId,
      });
    }
    return built;
  }

  /**
   * Cache entries for these people, building and caching the misses.
   * @param {readonly string[]} userIds
   */
  async function entriesOf(userIds) {
    const unique = [...new Set(userIds)];
    // The versions are read before the build reads Postgres, so a change that commits during
    // the build makes the store below a no-op instead of caching the old card.
    const { found: cached, versions } = await cards.getMany(unique);
    const misses = unique.filter((id) => !cached.has(id));
    const built = await build(misses);
    await cards.setMany(
      [...built].map(([userId, card]) => ({ userId, card, version: versions.get(userId) })),
    );
    return new Map([...cached, ...built]);
  }

  /**
   * What `viewerId` may see of each person (`profileViewsFor`).
   * @param {string} viewerId @param {readonly string[]} userIds
   */
  const viewsFor = (viewerId, userIds) =>
    read((stores) => stores.access.viewsFor(viewerId, [...new Set(userIds)], clock.now()));

  /**
   * `profileViewFor(viewerId, targetId)`: `full`, `preview` or `none` (ADR 0083). The one place
   * that decides; every surface that shows a profile goes through it.
   * @param {string} viewerId @param {string} targetId
   */
  const profileViewFor = async (viewerId, targetId) =>
    (await viewsFor(viewerId, [targetId])).get(targetId) ?? 'none';

  /**
   * @param {string} viewerId @param {readonly string[]} userIds
   */
  async function getCardsFor(viewerId, userIds) {
    const [views, entries] = await Promise.all([viewsFor(viewerId, userIds), entriesOf(userIds)]);
    const result = [];
    for (const id of userIds) {
      const entry = entries.get(id);
      const view = views.get(id);
      if (!entry || !view || view === 'none') continue;
      const card =
        view === 'full'
          ? entry.mode === 'private'
            ? await withSignedUrls(entry.full)
            : entry.full
          : entry.preview;
      if (card) {
        result.push(await pipelines.run(CARD_FIELDS_PIPELINE, card));
        // Label values are fixed words, never a person or a field (ADR 0085).
        deps.metrics?.count(
          'vouch_profile_privacy_card_views_total',
          'Cards served to viewers, by the variant they were allowed to see.',
          { view: view === 'full' ? 'full' : 'preview', mode: entry.mode },
        );
      }
    }
    return result;
  }

  /**
   * Full cards for staff: admin lookups, safety cases and lawful requests. Never for a viewer.
   * @param {readonly string[]} userIds
   */
  async function getStaffCards(userIds) {
    const entries = await entriesOf(userIds);
    const result = [];
    for (const id of userIds) {
      const entry = entries.get(id);
      if (entry)
        result.push(await pipelines.run(CARD_FIELDS_PIPELINE, await withSignedUrls(entry.full)));
    }
    return result;
  }

  /**
   * The card as a stranger sees it, for "see as others see you". A public profile shows in full.
   * @param {string} userId
   */
  async function previewOf(userId) {
    const entry = (await entriesOf([userId])).get(userId);
    const card = entry ? (entry.mode === 'public' ? entry.full : entry.preview) : null;
    return card ? pipelines.run(CARD_FIELDS_PIPELINE, card) : null;
  }

  /**
   * Names for lists the viewer owns (their blocked people), whatever the access decision: a
   * private profile gives its first name only (ADR 0083).
   * @param {readonly string[]} userIds
   */
  async function namesOf(userIds) {
    const entries = await entriesOf(userIds);
    return userIds.flatMap((id) => {
      const entry = entries.get(id);
      return entry
        ? [
            {
              userId: entry.full.userId,
              name: entry.mode === 'public' ? entry.full.name : firstNameOf(entry.full.name),
            },
          ]
        : [];
    });
  }

  /**
   * Personal data for the export (`GET /v1/me/export`).
   * @param {string} userId
   */
  async function exportFor(userId) {
    const [user, data] = await Promise.all([
      identity.getUser(userId),
      read(async (stores) => ({
        profile: await stores.profiles.find(userId),
        photos: await stores.photos.listForUser(userId),
        sections: await stores.sections.listForUser(userId),
      })),
    ]);
    if (!user || !data.profile) return { profile: null };
    const { privacy: _privacy, ...view } = ownProfileView({
      profile: data.profile,
      publicId: user.publicId,
      photos: data.photos,
      sections: data.sections,
      url: media.photoUrl,
      signedUrl: await signedLookup(media, data.photos, deps.metrics),
      now: clock.now(),
    });
    return { profile: { ...view, birthDate: data.profile.birthDate } };
  }

  /** @param {string} userId */
  const isActive = async (userId) =>
    (await read((stores) => stores.profiles.find(userId)))?.status === 'active';

  return {
    getCardsFor,
    getStaffCards,
    namesOf,
    profileViewFor,
    viewsFor,
    previewOf,
    exportFor,
    isActive,
  };
}
