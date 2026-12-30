// @ts-check
import { PRIVATE_PHOTO_PREFIX } from './application/private-photos.js';
import { makeProcessing } from './application/process.js';
import { makeRelease } from './application/release.js';
import { makeReview } from './application/review.js';
import { makeDirectUploads } from './application/direct.js';
import { makeUploadUseCases } from './application/uploads.js';

/**
 * Public in-process API of media. Other modules call only this.
 * - `deleteObjects(keys)`: deletes stored objects under `photos/` or `uploads/` (idempotent).
 * - `releaseUpload(uploadId, userId)`: forgets one upload (a photo the user deleted) and deletes
 *   all its objects, including a result still being processed (idempotent).
 * - `photoUrl(key)`: the public CDN URL of a variant key.
 * - Phase 20 (ADR 0082): `signedPhotoUrl(key)` (hidden photos), `copyPhoto({from, to})`,
 *   `photoExists(key)` and `purgeCdn(keys)` for the profile photo move job.
 * - `resolveReview(uploadId, 'approve' | 'reject')`: the moderation queue's decision on a photo
 *   held for review (Phase 10 calls it). Idempotent.
 * - `listInReview({ afterId, limit })`: photos waiting for review, with 5-minute signed URLs.
 * - `readPhoto(key)`: a stored photo variant's bytes (Phase 15A, verification requests).
 * - `privateObjects`: existence check, signed read, read, encrypted write and delete for private
 *   `verification/` objects, in R2_PRIVATE_BUCKET when set (ADR 0146). No presigned upload.
 * - `prepareVerificationImage(bytes)`: ADR 0146, a checked, re-encoded verification image.
 * - Phase 15B (ADR 0040): `createUpload({ userId, purpose, contentType, sizeBytes })` for the
 *   club purposes (`post_image`, `club_logo`, `club_proof`; the caller checks the grant),
 *   `uploadOf(uploadId)` (owner, purpose, status) and `takeProof(uploadId, userId)`, which reads
 *   a confirmed club proof once and deletes it (clubs seals it).
 * @param {import('./ports.js').MediaDeps} deps
 */
export function createMediaApi(deps) {
  const { deleteObjects, releaseUpload } = makeRelease(deps);
  const { resolveReview } = makeProcessing(deps);
  const base = deps.settings.cdnBaseUrl.replace(/\/+$/, '');
  const { listInReview, privateObjects } = makeReview(deps);
  const uploads = makeUploadUseCases(deps);
  const direct = makeDirectUploads(deps, deps.imageSlots);
  return {
    /**
     * @param {{ userId: string, purpose: 'post_image' | 'club_logo' | 'club_cover' | 'club_proof' | 'event_cover' | 'event_organiser_doc', contentType: 'image/jpeg' | 'image/png' | 'image/webp', sizeBytes: number }} input
     */
    createUpload: (input) => uploads.create(input),
    uploadOf: uploads.uploadOf,
    takeProof: uploads.takeProof,
    /**
     * Phase 15A (verification requests): reads a stored photo variant (`photos/…`), at most
     * 10 MB, so a requested face check can be matched against the profile.
     * @param {string} key
     */
    readPhoto: async (key) => {
      if (!key.startsWith('photos/') && !key.startsWith(PRIVATE_PHOTO_PREFIX)) {
        throw new Error('not a photo key');
      }
      return deps.storage.read(key, 10 * 1024 * 1024);
    },
    /**
     * Phase 20 (ADR 0082): a short-lived GET URL of a hidden photo. Only for `private-photos/`
     * keys; the caller has already decided the viewer may see it (profiles' access function).
     * @param {string} key
     */
    signedPhotoUrl: async (key) => {
      if (!key.startsWith(PRIVATE_PHOTO_PREFIX)) throw new Error('not a private photo key');
      return deps.storage.presignGet({
        key,
        expiresInSeconds: deps.settings.privatePhotoUrlTtlSeconds ?? 600,
      });
    },
    /**
     * Phase 20: copies a photo variant between the public and private prefixes (the move job).
     * Idempotent: the target is overwritten with the same bytes.
     * @param {{ from: string, to: string }} input
     */
    copyPhoto: async ({ from, to }) => {
      const valid = (/** @type {string} */ k) =>
        k.startsWith('photos/') || k.startsWith(PRIVATE_PHOTO_PREFIX);
      if (!valid(from) || !valid(to) || from === to) throw new Error('not a photo key');
      const bytes = await deps.storage.read(from, 10 * 1024 * 1024);
      await deps.storage.write(to, bytes, {
        contentType: 'image/webp',
        cacheControl: to.startsWith(PRIVATE_PHOTO_PREFIX)
          ? 'private, no-store'
          : 'public, max-age=31536000, immutable',
      });
    },
    /** @param {string} key */
    photoExists: async (key) => (await deps.storage.head(key)) !== null,
    /**
     * Phase 20: asks the CDN to forget these public URLs (an old public photo that was just made
     * private). Throws when the CDN refuses, so the move job retries. With no purge endpoint
     * configured (development) it only logs the count.
     * @param {readonly string[]} keys
     */
    purgeCdn: async (keys) => {
      if (keys.length === 0) return;
      const purge = deps.settings.cdnPurge;
      if (!purge) {
        deps.logger.info({ count: keys.length }, 'cdn purge skipped: no purge endpoint configured');
        return;
      }
      const response = await fetch(purge.url, {
        method: 'POST',
        headers: { authorization: `Bearer ${purge.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ files: keys.map((k) => `${base}/${k}`) }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`cdn purge failed with status ${response.status}`);
    },
    listInReview,
    privateObjects,
    /**
     * Upload fix (ADR 0146): a verification image sent to the API, checked (size, real type)
     * and re-encoded as a JPEG of at most 2048 px, upright, with no metadata. Kept in memory: the
     * caller encrypts it before `privateObjects.write`.
     */
    prepareVerificationImage: direct.prepareVerificationImage,
    deleteObjects,
    releaseUpload,
    resolveReview,
    /** @param {string} key */
    photoUrl: (key) => `${base}/${key}`,
  };
}

/** @typedef {ReturnType<typeof createMediaApi>} MediaApi */
