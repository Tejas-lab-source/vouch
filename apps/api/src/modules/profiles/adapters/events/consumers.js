// @ts-check
import { createProfilesStores } from '../pg/stores.js';

/**
 * Adapts the profile consumers to event handlers: each runs in the inbox transaction, as
 * `vouch_profiles`, with outbox emit and after-commit hooks from the platform.
 * @param {ReturnType<typeof import('../../application/events.js').makeProfileConsumers>} consumers
 * @returns {Record<string, import('../../../../platform/events/consume.js').EventHandler>}
 */
export function profileEventHandlers(consumers) {
  /** @param {import('../../../../platform/events/consume.js').EventContext} context */
  const scopeOf = ({ tx, emit, afterCommit }) => ({
    stores: createProfilesStores(tx),
    emit,
    afterCommit,
  });
  return {
    'user.created.v1': (payload, context) => consumers.onUserCreated(payload, scopeOf(context)),
    'user.deleted.v1': (payload, context) => consumers.onUserDeleted(payload, scopeOf(context)),
    'user.graduation_changed.v1': (payload, context) =>
      consumers.onGraduationChanged(payload, scopeOf(context)),
    'user.biometric_withdrawn.v1': (payload, context) =>
      consumers.onBiometricWithdrawn(/** @type {any} */ (payload), scopeOf(context)),
    'verification.decided.v1': (payload, context) =>
      consumers.onVerificationDecided(/** @type {any} */ (payload), scopeOf(context)),
    'verification.face_passed.v1': (payload, context) =>
      consumers.onFacePassed(/** @type {any} */ (payload), scopeOf(context)),
    'verification.student_confirmed.v1': (payload, context) =>
      consumers.onStudentConfirmed(/** @type {any} */ (payload), scopeOf(context)),
    'profile.privacy_changed.v1': (payload, context) =>
      consumers.onPrivacyChanged(/** @type {any} */ (payload), scopeOf(context)),
    'swipe.recorded.v1': (payload, context) =>
      consumers.onSwipeRecorded(/** @type {any} */ (payload), scopeOf(context)),
    'match.created.v1': (payload, context) =>
      consumers.onMatchCreated(/** @type {any} */ (payload), scopeOf(context)),
    'user.erasure_deferred.v1': (payload, context) =>
      consumers.onErasureDeferred(/** @type {any} */ (payload), scopeOf(context)),
    // Phase 15B (ADR 0040): only profile photos belong to a profile. Post images and club
    // logos never appear on a profile or count toward its photos.
    'photo.uploaded.v1': async (payload, context) => {
      if (isProfilePhoto(payload)) await consumers.onPhotoUploaded(payload, scopeOf(context));
    },
    'photo.approved.v1': async (payload, context) => {
      if (isProfilePhoto(payload)) {
        await consumers.onPhotoResult(payload, 'approved', scopeOf(context));
      }
    },
    'photo.rejected.v1': async (payload, context) => {
      if (isProfilePhoto(payload)) {
        await consumers.onPhotoResult(payload, 'rejected', scopeOf(context));
      }
    },
  };
}

/** @param {{ purpose?: string }} payload  A missing purpose is a profile photo (old payloads). */
export const isProfilePhoto = (payload) =>
  payload.purpose === undefined || payload.purpose === 'profile_photo';
