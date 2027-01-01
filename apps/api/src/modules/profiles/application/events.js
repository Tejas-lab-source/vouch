// @ts-check
import { discoverySettingsChanged, profileUpdated } from '@vouch/contracts';
import { checkProfileText } from '../domain/text.js';
import { nextPhotoPosition } from '../domain/profile.js';
import { applyChange } from './changes.js';
import { makeProfileModeration } from './moderation.js';

/**
 * Consumers of identity and media events. Each runs in the consumer's inbox transaction, so a
 * redelivered event is skipped by the inbox, and every handler is also idempotent by itself.
 * @param {import('../ports.js').ProfilesDeps & { createEmptyProfile: ReturnType<typeof import('./profile.js').makeProfileUseCases>['createEmptyProfile'] }} deps
 */
export function makeProfileConsumers(deps) {
  const { media, cards, clock, photosMax, createEmptyProfile, identity } = deps;
  const { applyHidden } = makeProfileModeration(deps);

  /**
   * @typedef {import('./changes.js').ChangeScope & { afterCommit: (fn: () => unknown) => void }} Scope
   */

  /**
   * The locked profile of a photo event's user. Null when the account is gone (deleted): the
   * event is then skipped. A profile missing for a live account means user.created.v1 is still
   * queued, so the event fails and is retried with backoff.
   * @param {Scope} scope
   * @param {string} userId
   */
  async function lockedProfile(scope, userId) {
    const profile = await scope.stores.profiles.findForUpdate(userId);
    if (profile) return profile;
    const user = await identity.getUser(userId);
    if (!user || user.status === 'deleted') return null;
    throw new Error('profile not created yet');
  }

  return {
    /**
     * `user.created.v1`: create exactly one empty profile.
     * Phase 24 (ADR 0119): the first name from sign-up is kept when it passes the same text
     * rules as any profile text (no links or phone numbers); otherwise the profile asks for it.
     * @param {{ userId: string, collegeId: string, clusterId: string, birthDate: string, firstName?: string }} payload
     * @param {Scope} scope
     */
    async onUserCreated(payload, { stores }) {
      const { firstName, ...user } = payload;
      const name = firstName?.trim();
      const usable = name && checkProfileText(name).errors.length === 0 ? name : null;
      await createEmptyProfile(stores, { ...user, name: usable });
    },

    /**
     * `photo.uploaded.v1`: show the photo as pending straight away.
     * @param {{ uploadId: string, userId: string }} payload
     * @param {Scope} scope
     */
    async onPhotoUploaded(payload, scope) {
      const profile = await lockedProfile(scope, payload.userId);
      if (!profile) return;
      const photos = await scope.stores.photos.listForUser(payload.userId);
      if (photos.some((p) => p.id === payload.uploadId)) return;
      const position = nextPhotoPosition(photos, photosMax);
      if (position === null) throw new Error(`no free photo position for ${payload.uploadId}`);
      await scope.stores.photos.insert({
        id: payload.uploadId,
        userId: payload.userId,
        status: 'pending',
        position,
        key1080: null,
        key400: null,
        at: clock.now(),
      });
      await applyChange(scope, profile, ['photos'], clock.now());
      scope.afterCommit(() => cards.invalidate(payload.userId));
    },

    /**
     * `photo.approved.v1` and `photo.rejected.v1`. A photo the owner already deleted stays
     * deleted, and its late result is discarded.
     * @param {{ photoId: string | null, uploadId: string, userId: string, keys?: import('../ports.js').PhotoKeys, faces?: number }} payload
     * @param {'approved' | 'rejected'} status
     * @param {Scope} scope
     */
    async onPhotoResult(payload, status, scope) {
      const photoId = payload.photoId ?? payload.uploadId;
      const profile = await lockedProfile(scope, payload.userId);
      if (!profile) return;
      const photo = await scope.stores.photos.findForUpdate(photoId);
      if (photo?.status === 'deleted') {
        await media.releaseUpload(payload.uploadId, payload.userId);
        return;
      }
      const keys = status === 'approved' ? (payload.keys ?? null) : null;
      if (photo) {
        await scope.stores.photos.setStatus(photoId, status, keys, clock.now());
      } else {
        const photos = await scope.stores.photos.listForUser(payload.userId);
        await scope.stores.photos.insert({
          id: photoId,
          userId: payload.userId,
          status,
          position: nextPhotoPosition(photos, photosMax) ?? photosMax - 1,
          key1080: keys?.w1080 ?? null,
          key400: keys?.w400 ?? null,
          at: clock.now(),
        });
      }
      // Phase 33: how many faces the automatic check found (the main photo should show one).
      if (status === 'approved' && typeof payload.faces === 'number') {
        await scope.stores.photos.setFaceCount?.(photoId, payload.faces);
      }
      await applyChange(scope, profile, ['photos'], clock.now());
      scope.afterCommit(() => cards.invalidate(payload.userId));
      // Phase 20: a new photo of a private profile must be stored privately; keep the cover true.
      scope.afterCommit(() => deps.enqueueReconcile?.(payload.userId));
    },

    /**
     * `swipe.recorded.v1` (Phase 20): swipe rates by the TARGET's mode, as a counter with only
     * fixed words as labels.
     * @param {{ targetId: string, direction: 'like' | 'pass' }} payload
     * @param {Scope} scope
     */
    async onSwipeRecorded({ targetId, direction }, scope) {
      const target = await scope.stores.profiles.find(targetId);
      deps.metrics?.count(
        'vouch_profile_privacy_swipes_total',
        'Swipes by the visibility mode of the person swiped on.',
        { mode: target?.visibilityMode ?? 'unchosen', direction },
      );
    },

    /**
     * `match.created.v1` (Phase 20): matches by the mode of each person in the pair.
     * @param {{ userLow: string, userHigh: string }} payload
     * @param {Scope} scope
     */
    async onMatchCreated({ userLow, userHigh }, scope) {
      for (const id of [userLow, userHigh]) {
        const profile = await scope.stores.profiles.find(id);
        deps.metrics?.count(
          'vouch_profile_privacy_matches_total',
          'Matches by the visibility mode of each person in the pair.',
          { mode: profile?.visibilityMode ?? 'unchosen' },
        );
      }
    },

    /**
     * `profile.privacy_changed.v1` (Phase 20, ADR 0084): the reliable path that makes the move
     * job run. The caches were cleared by the writer; clear again in case a build raced it.
     * @param {{ userId: string }} payload
     * @param {Scope} scope
     */
    async onPrivacyChanged({ userId }, scope) {
      scope.afterCommit(async () => {
        await cards.invalidate(userId);
        deps.enqueueReconcile?.(userId);
      });
    },

    /**
     * `user.graduation_changed.v1` (Phase 15A, ADR 0038): a lapsed graduation hides the
     * profile; a re-verification lifts that reason (other reasons, like a report, stay).
     * @param {{ userId: string, status: 'ok' | 'due_soon' | 'lapsed' }} payload
     * @param {Scope} scope
     */
    async onGraduationChanged({ userId, status }, scope) {
      if (status === 'due_soon') return;
      const profile = await scope.stores.profiles.findForUpdate(userId);
      if (!profile) return;
      await applyHidden(
        scope,
        userId,
        status === 'lapsed' ? { add: 'graduation' } : { remove: ['graduation'] },
      );
      scope.afterCommit(() => cards.invalidate(userId));
    },

    /**
     * `user.biometric_withdrawn.v1` (Phase 15A): a student-ID account that must verify again
     * is hidden until its new review is approved.
     * @param {{ userId: string, reverify: boolean }} payload
     * @param {Scope} scope
     */
    async onBiometricWithdrawn({ userId, reverify }, scope) {
      if (!reverify) return;
      if (!(await scope.stores.profiles.findForUpdate(userId))) return;
      await applyHidden(scope, userId, { add: 'reverification' });
      scope.afterCommit(() => cards.invalidate(userId));
    },

    /**
     * `verification.decided.v1` (Phase 15A): an approved review shows a re-verified profile.
     * @param {{ userId: string, decision: string }} payload
     * @param {Scope} scope
     */
    async onVerificationDecided({ userId, decision }, scope) {
      if (decision !== 'approved') return;
      if (!(await scope.stores.profiles.findForUpdate(userId))) return;
      await applyHidden(scope, userId, { remove: ['reverification'] });
      scope.afterCommit(async () => {
        await cards.invalidate(userId);
        // Phase 30: an approved face review adds a face template: check the main photo again.
        deps.enqueueReconcile?.(userId);
      });
    },

    /**
     * `verification.face_passed.v1` (Phase 30, ADR 0140): the face template now exists, so the
     * main photo is checked against it again (a face account's main photo must match).
     * @param {{ userId: string }} payload
     * @param {Scope} scope
     */
    async onFacePassed({ userId }, scope) {
      scope.afterCommit(() => deps.enqueueReconcile?.(userId));
    },

    /**
     * `verification.student_confirmed.v1` (Phase 30, ADR 0141, A3): a face account became a
     * verified student. When the moderator corrected its college, the profile follows it (home
     * cluster, a discovery cluster equal to the new home cleared) and decks are rebuilt. The
     * main-photo rule for face accounts no longer applies, so the profile is reconciled.
     * @param {{ userId: string, collegeId: string, collegeCorrected: boolean }} payload
     * @param {Scope} scope
     */
    async onStudentConfirmed({ userId, collegeId, collegeCorrected }, scope) {
      if (collegeCorrected) {
        const [college] = await scope.stores.colleges.byIds([collegeId]);
        const at = clock.now();
        const moved = college
          ? await scope.stores.profiles.setCollege(userId, collegeId, college.clusterId, at)
          : null;
        if (moved) {
          await scope.emit(profileUpdated, {
            userId,
            status: moved.status,
            changed: ['discoveryCluster'],
            updatedAt: at.toISOString(),
          });
          await scope.emit(discoverySettingsChanged, {
            userId,
            version: moved.version,
            changed: ['discoveryCluster'],
            changedAt: at.toISOString(),
          });
        }
      }
      scope.afterCommit(async () => {
        await cards.invalidate(userId);
        deps.enqueueReconcile?.(userId);
      });
    },

    /**
     * `user.erasure_deferred.v1` (Phase 15A, ADR 0036): a deleted account under a legal hold
     * disappears now; its data is erased when the hold is released (user.deleted.v1).
     * @param {{ userId: string }} payload
     * @param {Scope} scope
     */
    async onErasureDeferred({ userId }, scope) {
      if (!(await scope.stores.profiles.findForUpdate(userId))) return;
      await applyHidden(scope, userId, { add: 'account_deleted' });
      scope.afterCommit(() => cards.invalidate(userId));
    },

    /**
     * `user.deleted.v1`: delete the photo files, then the profile (photos and sections
     * cascade). Running twice is harmless.
     * @param {{ userId: string }} payload
     * @param {Scope} scope
     */
    async onUserDeleted({ userId }, scope) {
      const photos = await scope.stores.photos.listForUser(userId);
      const objectKeys = photos.flatMap((p) => [p.key1080, p.key400]).filter((k) => k !== null);
      if (objectKeys.length > 0) await media.deleteObjects(objectKeys);
      await scope.stores.profiles.remove(userId);
      scope.afterCommit(() => cards.invalidate(userId));
    },
  };
}
