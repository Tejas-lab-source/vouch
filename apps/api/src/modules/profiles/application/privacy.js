// @ts-check
import { PREVIEW_FIELDS, profilePrivacyChanged, ServiceError } from '@vouch/contracts';
import { pickCover } from '../domain/privacy.js';
import { applyChange } from './changes.js';
import { coverCandidates } from './cards.js';

/**
 * Keeps only known preview fields, once each, in catalog order. Unknown names are dropped so a
 * stored list can never name something the preview does not understand.
 * @param {readonly string[] | undefined | null} fields
 * @returns {string[]}
 */
export function normaliseVisibleFields(fields) {
  const wanted = new Set(fields ?? []);
  return PREVIEW_FIELDS.filter((f) => wanted.has(f));
}

/** The pipeline safety contributes to: is this photo the account's own verified face? */
export const COVER_FACE_CHECK = 'profiles.coverFaceCheck';

/**
 * Private / public profile settings (Phase 20, ADR 0080 to 0083): read and change the mode, the
 * preview fields and the cover photo; the one-time prompt; "see as others see you"; and
 * `reconcile`, which keeps the cover, the hide reason and the photo targets true after any
 * photo change.
 * @param {import('../ports.js').ProfilesDeps & { settings?: { recheckSeconds?: number, snoozeDays?: number } }} deps
 * @param {{ ensureProfile: (userId: string) => Promise<void>, previewOf: (userId: string) => Promise<unknown | null>, applyHidden: (scope: any, userId: string, change: any) => Promise<unknown> }} helpers
 */
export function makePrivacyUseCases(deps, helpers) {
  const { useCase, uow, read, cards, pipelines, clock } = deps;
  const recheckMs = (deps.settings?.recheckSeconds ?? 3600) * 1000;
  const snoozeMs = (deps.settings?.snoozeDays ?? 7) * 86_400_000;

  /** @param {string} userId */
  const enabled = async (userId) =>
    deps.flags
      ? deps.flags.isEnabledOr('profile.privacy.v1', { userId }, deps.privacyDefault ?? false)
      : (deps.privacyDefault ?? false);

  /**
   * Runs the cover face check on photos that have no answer, or a failed answer that is old
   * enough to repeat. Fail closed: a provider error leaves the photo not eligible and stores
   * nothing, so the next call tries again. Stores only `match`, `no_match` or `no_template`.
   * @param {string} userId
   * @param {readonly import('../ports.js').PhotoRecord[]} photos
   * @returns {Promise<import('../ports.js').PhotoRecord[]>}
   */
  async function checkPhotos(userId, photos) {
    const now = clock.now();
    const due = photos.filter(
      (p) =>
        p.status === 'approved' &&
        !p.disabled &&
        p.key1080 &&
        (p.faceMatch === null ||
          p.faceMatch === undefined ||
          // Phase 30: no template yet is a database look-up, not a provider call: ask again
          // every time, so a face check that has just passed counts at once.
          p.faceMatch === 'no_template' ||
          (p.faceMatch !== 'match' &&
            (!p.faceCheckedAt || now.getTime() - p.faceCheckedAt.getTime() >= recheckMs))),
    );
    if (due.length === 0) return [...photos];
    /** @type {Map<string, 'match' | 'no_match' | 'no_template'>} */
    const results = new Map();
    for (const photo of due) {
      try {
        const out = /** @type {{ result?: string } | null} */ (
          await pipelines.run(COVER_FACE_CHECK, { userId, photoKey: photo.key1080 })
        );
        const result = out?.result;
        if (result === 'match' || result === 'no_match' || result === 'no_template') {
          results.set(photo.id, result);
        }
      } catch {
        // Fail closed: not eligible now, asked again next time. The error text is not logged
        // with the photo key (hidden data never reaches logs).
      }
    }
    if (results.size > 0) {
      await uow.run(async ({ stores }) => {
        for (const [id, result] of results) await stores.photos.setFaceMatch(id, result, now);
      });
    }
    return photos.map((p) => {
      const result = results.get(p.id);
      return result ? { ...p, faceMatch: result, faceCheckedAt: now } : p;
    });
  }

  /**
   * @param {readonly import('../ports.js').PhotoRecord[]} photos
   */
  const eligibleOf = (photos) =>
    photos.filter(
      (p) => p.status === 'approved' && !p.disabled && p.faceMatch === 'match' && p.key1080,
    );

  /**
   * @param {readonly import('../ports.js').PhotoRecord[]} photos
   * @returns {'no_photo' | 'no_face_verification' | 'no_matching_photo' | null}
   */
  function unavailableReason(photos) {
    if (eligibleOf(photos).length > 0) return null;
    const approved = photos.filter((p) => p.status === 'approved' && !p.disabled);
    if (approved.length === 0) return 'no_photo';
    return approved.some((p) => p.faceMatch === 'no_match')
      ? 'no_matching_photo'
      : 'no_face_verification';
  }

  /**
   * @param {import('../ports.js').ProfileRecord} profile
   * @param {readonly import('../ports.js').PhotoRecord[]} photos
   * @param {boolean} on
   */
  function privacyView(profile, photos, on) {
    const eligible = eligibleOf(photos);
    const reason = unavailableReason(photos);
    const now = clock.now().getTime();
    const snoozed = profile.privacyPromptSnoozedUntil
      ? profile.privacyPromptSnoozedUntil.getTime() > now
      : false;
    return {
      enabled: on,
      mode: profile.visibilityMode ?? null,
      chosenAt: profile.privacyChosenAt ? profile.privacyChosenAt.toISOString() : null,
      promptDue: on && !profile.privacyChosenAt && profile.visibilityMode === 'public' && !snoozed,
      visibleFields: normaliseVisibleFields(profile.visibleFields),
      coverPhotoId:
        profile.visibilityMode === 'private'
          ? pickCover(eligible, profile.coverPhotoId)
          : (profile.coverPhotoId ?? null),
      eligiblePhotoIds: eligible.map((p) => p.id),
      privateAvailable: reason === null,
      unavailableReason: reason,
      movePending: photos.some(
        (p) =>
          p.status === 'approved' && (p.location ?? 'public') !== (p.targetLocation ?? 'public'),
      ),
    };
  }

  /** @param {string} userId */
  async function load(userId) {
    await helpers.ensureProfile(userId);
    const data = await read(
      async (stores) => ({
        profile: await stores.profiles.find(userId),
        photos: await stores.photos.listForUser(userId),
      }),
      { snapshot: true },
    );
    if (!data.profile) throw new ServiceError('NOT_FOUND');
    return { profile: data.profile, photos: data.photos };
  }

  /** @param {string} userId */
  async function current(userId) {
    const on = await enabled(userId);
    const { profile, photos } = await load(userId);
    // The cover check only matters where privacy can be chosen or already is private.
    const checked =
      on || profile.visibilityMode === 'private' ? await checkPhotos(userId, photos) : photos;
    return privacyView(profile, checked, on);
  }

  /**
   * Where each approved photo should be stored for this mode and cover (ADR 0082): everything
   * is public in public mode; in private mode only the cover is.
   * @param {'public' | 'private'} mode @param {string | null} coverId
   * @param {readonly import('../ports.js').PhotoRecord[]} photos
   */
  const targetsFor = (mode, coverId, photos) =>
    photos
      .filter((p) => p.status === 'approved')
      .map((p) => ({
        id: p.id,
        target: /** @type {'public' | 'private'} */ (
          mode === 'private' && p.id !== coverId ? 'private' : 'public'
        ),
      }));

  /**
   * Sets targets inside the transaction. Returns whether any photo must move.
   * @param {import('../ports.js').ProfilesStores} stores
   * @param {string} userId @param {'public' | 'private'} mode @param {string | null} coverId
   * @param {readonly import('../ports.js').PhotoRecord[]} photos
   */
  async function applyTargets(stores, userId, mode, coverId, photos) {
    let moves = false;
    for (const side of /** @type {const} */ (['public', 'private'])) {
      const ids = targetsFor(mode, coverId, photos)
        .filter((t) => t.target === side)
        .map((t) => t.id);
      await stores.photos.setTargetLocation(userId, ids, side, clock.now());
    }
    for (const t of targetsFor(mode, coverId, photos)) {
      const photo = photos.find((p) => p.id === t.id);
      if (photo && (photo.location ?? 'public') !== t.target) moves = true;
    }
    return moves;
  }

  const getProfilePrivacy = useCase(
    'profiles.getProfilePrivacy',
    async (/** @type {unknown} */ _input, ctx) =>
      current(/** @type {string} */ (ctx.actor?.userId)),
  );

  const putProfilePrivacy = useCase(
    'profiles.putProfilePrivacy',
    /** @param {{ mode?: 'public' | 'private', visibleFields?: string[], coverPhotoId?: string }} input */
    async (input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      if (!(await enabled(userId))) throw new ServiceError('PROFILE_PRIVACY_UNAVAILABLE');
      await helpers.ensureProfile(userId);
      // The face checks call a provider: never inside the transaction.
      const before = await load(userId);
      await checkPhotos(userId, before.photos);
      const moves = await uow.run(async (scope) => {
        const { stores, emit } = scope;
        const profile = await stores.profiles.findForUpdate(userId);
        if (!profile) throw new ServiceError('NOT_FOUND');
        const photos = await stores.photos.listForUserForUpdate(userId);
        const previous = profile.visibilityMode ?? null;
        const mode = input.mode ?? previous;
        if (!mode) {
          throw new ServiceError('VALIDATION_FAILED', { message: 'Choose public or private.' });
        }
        const fields = input.visibleFields
          ? normaliseVisibleFields(input.visibleFields)
          : normaliseVisibleFields(profile.visibleFields);
        const eligible = eligibleOf(photos);
        /** @type {string | null} */
        let cover = profile.coverPhotoId ?? null;
        if (mode === 'private') {
          if (input.coverPhotoId && !eligible.some((p) => p.id === input.coverPhotoId)) {
            throw new ServiceError('PROFILE_PRIVACY_NO_COVER');
          }
          cover = pickCover(eligible, input.coverPhotoId ?? profile.coverPhotoId);
          if (!cover) throw new ServiceError('PROFILE_PRIVACY_NO_COVER');
        }
        /** @type {('mode' | 'fields' | 'cover')[]} */
        const change = [];
        if (mode !== previous) change.push('mode');
        if (fields.join() !== normaliseVisibleFields(profile.visibleFields).join()) {
          change.push('fields');
        }
        if (mode === 'private' && cover !== (profile.coverPhotoId ?? null)) change.push('cover');
        const now = clock.now();
        await stores.profiles.setPrivacy(
          userId,
          {
            visibilityMode: mode,
            visibleFields: fields,
            coverPhotoId: cover,
            ...(input.mode ? { chosenAt: profile.privacyChosenAt ?? now } : {}),
            snoozedUntil: null,
          },
          now,
        );
        const needsMove = await applyTargets(stores, userId, mode, cover, photos);
        // Leaving private mode (or fixing the cover) lifts the "no cover" hide.
        await helpers.applyHidden(scope, userId, { remove: ['no_cover'] });
        const fresh = (await stores.profiles.findForUpdate(userId)) ?? profile;
        await applyChange(
          scope,
          { ...fresh, visibilityMode: mode, visibleFields: fields, coverPhotoId: cover },
          ['privacy'],
          now,
        );
        if (change.includes('mode')) {
          deps.metrics?.count(
            'vouch_profile_privacy_mode_switches_total',
            'Visibility mode changes, by the mode switched to.',
            { to: mode },
          );
        }
        if (change.length > 0) {
          await emit(profilePrivacyChanged, {
            userId,
            mode,
            previousMode: previous,
            change,
            changedAt: now.toISOString(),
          });
        }
        return needsMove;
      });
      await cards.invalidate(userId);
      void moves;
      return current(userId);
    },
  );

  const snoozeProfilePrivacyPrompt = useCase(
    'profiles.snoozeProfilePrivacyPrompt',
    async (/** @type {unknown} */ _input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      await helpers.ensureProfile(userId);
      await uow.run(({ stores }) =>
        stores.profiles.setPrivacy(
          userId,
          { snoozedUntil: new Date(clock.now().getTime() + snoozeMs) },
          clock.now(),
        ),
      );
      return current(userId);
    },
  );

  const getProfilePreview = useCase(
    'profiles.getProfilePreview',
    async (/** @type {unknown} */ _input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      await helpers.ensureProfile(userId);
      const card = await helpers.previewOf(userId);
      if (!card) throw new ServiceError('PROFILE_INCOMPLETE');
      return { card };
    },
  );

  /**
   * Keeps a person's privacy state true after any photo change (the `profiles.photoVisibility`
   * job calls it before it moves files): runs the face checks, picks or replaces the cover,
   * hides the profile with `no_cover` when none is left (and lifts it when one appears), and
   * sets where each photo should be stored. Idempotent.
   * @param {string} userId
   * @returns {Promise<{ moves: boolean }>}
   */
  async function reconcile(userId) {
    const before = await read(async (stores) => ({
      profile: await stores.profiles.find(userId),
      photos: await stores.photos.listForUser(userId),
    }));
    if (!before.profile) return { moves: false };
    if (before.profile.visibilityMode === 'private') await checkPhotos(userId, before.photos);
    // Phase 30 (ADR 0140): a face account's main photo must be its verified face.
    const faceAccount =
      (await deps.identity.getUsersByIds([userId]))[0]?.verificationMethod === 'face';
    if (faceAccount && before.profile.visibilityMode !== 'private') {
      const main = mainPhotoOf(before.photos);
      if (main) await checkPhotos(userId, [main]);
    }
    return uow.run(async (scope) => {
      const { stores, emit } = scope;
      const profile = await stores.profiles.findForUpdate(userId);
      if (!profile) return { moves: false };
      const photos = await stores.photos.listForUserForUpdate(userId);
      const mode = profile.visibilityMode === 'public' ? 'public' : 'private';
      const cover =
        mode === 'private'
          ? pickCover(eligibleOf(photos), profile.coverPhotoId)
          : (profile.coverPhotoId ?? null);
      const now = clock.now();
      if (mode === 'private' && cover !== (profile.coverPhotoId ?? null)) {
        await stores.profiles.setPrivacy(userId, { coverPhotoId: cover }, now);
        await emit(profilePrivacyChanged, {
          userId,
          mode,
          previousMode: mode,
          change: ['cover'],
          changedAt: now.toISOString(),
        });
      }
      const moves = profile.visibilityMode
        ? await applyTargets(stores, userId, mode, cover, photos)
        : false;
      const hiddenNow =
        (profile.hiddenReasons ?? []).includes('no_cover') && profile.status === 'hidden';
      if (profile.visibilityMode === 'private' && !cover && profile.status !== 'pending') {
        if (!hiddenNow) {
          await helpers.applyHidden(scope, userId, { add: 'no_cover' });
          await emit(profilePrivacyChanged, {
            userId,
            mode,
            previousMode: mode,
            change: ['cover_missing'],
            changedAt: now.toISOString(),
          });
        }
      } else if (hiddenNow) {
        await helpers.applyHidden(scope, userId, { remove: ['no_cover'] });
      }
      if (faceAccount) {
        // Fail closed: no answer yet (a provider error) hides the profile too, until it matches.
        const main = mainPhotoOf(photos);
        const wrongFace = Boolean(main && main.faceMatch !== 'match');
        const faceHidden =
          (profile.hiddenReasons ?? []).includes('face_photo') && profile.status === 'hidden';
        if (wrongFace && !faceHidden) {
          await helpers.applyHidden(scope, userId, { add: 'face_photo' });
        } else if (!wrongFace && faceHidden) {
          await helpers.applyHidden(scope, userId, { remove: ['face_photo'] });
        }
      }
      return { moves };
    });
  }

  return {
    getProfilePrivacy,
    putProfilePrivacy,
    snoozeProfilePrivacyPrompt,
    getProfilePreview,
    reconcile,
    privacyView,
    current,
    coverCandidates,
    ownPrivacy: (/** @type {string} */ userId) => current(userId),
  };
}

/**
 * Phase 30: the main photo (the first approved, visible one by position), or null.
 * @param {readonly import('../ports.js').PhotoRecord[]} photos
 */
function mainPhotoOf(photos) {
  return (
    [...photos]
      .filter((p) => p.status === 'approved' && !p.disabled && p.key1080)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))[0] ?? null
  );
}
