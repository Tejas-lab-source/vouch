// @ts-check
import { photoUploaded, ServiceError } from '@vouch/contracts';
import {
  countsTowardLimit,
  isPrivateDocument,
  judgeConfirm,
  keys,
  objectsOf,
} from '../domain/upload.js';

/** @typedef {import('../domain/upload.js').UploadPurpose} UploadPurpose */

/**
 * `createUpload` and `confirmUpload`. Photo bytes never pass through the API: the client PUTs
 * straight to storage with a presigned URL whose content type and length are signed.
 * @param {import('../ports.js').MediaDeps} deps
 */
export function makeUploadUseCases(deps) {
  const { useCase, uow, storage, settings, clock, newId, lockKey } = deps;
  const ttlMs = settings.uploadUrlTtlSeconds * 1000;

  /**
   * The limit of open uploads for a purpose (Phase 15B, ADR 0040): profile photos keep
   * `PHOTOS_MAX` (6); the others have their own.
   * @param {UploadPurpose} purpose
   */
  const limitOf = (purpose) =>
    purpose === 'profile_photo'
      ? settings.photosMax
      : (new Map(Object.entries(settings.purposeLimits ?? {})).get(purpose) ?? settings.photosMax);

  /**
   * Presigns one upload for this user and purpose. The public route allows only profile
   * photos; clubs creates the others through the api after checking the grant.
   * @param {{ userId: string, contentType: 'image/jpeg' | 'image/png' | 'image/webp', sizeBytes: number, purpose: UploadPurpose }} input
   */
  async function create({ userId, contentType, sizeBytes, purpose }) {
    const purposeMax = new Map(Object.entries(settings.purposeMaxBytes ?? {})).get(purpose);
    if (sizeBytes > Math.min(settings.uploadMaxBytes, purposeMax ?? Infinity)) {
      throw new ServiceError('FILE_TOO_LARGE');
    }
    const now = clock.now();
    const id = newId();
    const rawKey = isPrivateDocument(purpose) ? keys.document(id, purpose) : keys.raw(id);

    await uow.run(async ({ tx, stores }) => {
      // Serialise this user's presigns so two parallel requests cannot both pass the limit.
      await lockKey(tx, `media:uploads:${userId}`);
      const uploads = await stores.uploads.listForUser(userId);
      const live = uploads.filter(
        (u) => (u.purpose ?? 'profile_photo') === purpose && countsTowardLimit(u, now, ttlMs),
      ).length;
      if (live >= limitOf(purpose)) throw new ServiceError('PHOTO_LIMIT_REACHED');
      await stores.uploads.insert({
        id,
        userId,
        rawKey,
        contentType,
        maxBytes: sizeBytes,
        createdAt: now,
        purpose,
      });
    });

    const url = await storage.presignPut({
      key: rawKey,
      contentType,
      contentLength: sizeBytes,
      expiresInSeconds: settings.uploadUrlTtlSeconds,
    });
    return {
      uploadId: id,
      url,
      method: /** @type {const} */ ('PUT'),
      headers: { 'content-type': contentType, 'content-length': String(sizeBytes) },
      expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
    };
  }

  const createUpload = useCase(
    'media.createUpload',
    /** @param {{ contentType: 'image/jpeg' | 'image/png' | 'image/webp', sizeBytes: number, purpose?: 'profile_photo' }} input */
    async (input, ctx) =>
      create({
        userId: /** @type {string} */ (ctx.actor?.userId),
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        purpose: 'profile_photo',
      }),
    { idempotent: true },
  );

  const confirmUpload = useCase(
    'media.confirmUpload',
    /** @param {{ id: string }} input */
    async (input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      const found = await deps.read((stores) => stores.uploads.findForUser(input.id, userId));
      if (!found) throw new ServiceError('NOT_FOUND');
      const object = found.status === 'pending' ? await storage.head(found.rawKey) : null;

      return uow.run(async ({ stores, emit }) => {
        const upload = await stores.uploads.findForUpdate(input.id);
        if (!upload || upload.userId !== userId) throw new ServiceError('NOT_FOUND');
        const verdict = judgeConfirm(upload, upload.status === 'pending' ? object : null);
        if (verdict === 'not_uploaded') throw new ServiceError('UPLOAD_NOT_UPLOADED');
        if (verdict !== 'confirm') return { uploadId: upload.id, status: verdict.already };

        const at = clock.now();
        await stores.uploads.markUploaded(upload.id, at);
        // A private document (club proof, event organiser document) is never processed or
        // published: its module reads and seals it (ADR 0040).
        if (isPrivateDocument(upload.purpose)) {
          return { uploadId: upload.id, status: /** @type {const} */ ('processing') };
        }
        await emit(photoUploaded, {
          uploadId: upload.id,
          userId,
          rawKey: upload.rawKey,
          contentType: upload.contentType,
          confirmedAt: at.toISOString(),
          ...(upload.purpose && upload.purpose !== 'profile_photo'
            ? { purpose: upload.purpose }
            : {}),
        });
        return { uploadId: upload.id, status: /** @type {const} */ ('processing') };
      });
    },
  );

  /**
   * Phase 15B: an upload's owner, purpose and status (clubs checks images it attaches).
   * @param {string} uploadId
   */
  async function uploadOf(uploadId) {
    const row = await deps.read((stores) => /** @type {any} */ (stores.uploads).find(uploadId));
    return row
      ? {
          id: /** @type {string} */ (row.id),
          userId: /** @type {string} */ (row.userId),
          purpose: /** @type {string} */ (row.purpose ?? 'profile_photo'),
          status: /** @type {string} */ (row.status),
          contentType: /** @type {string} */ (row.contentType),
        }
      : null;
  }

  /**
   * Phase 15B (ADR 0040): a confirmed private document's bytes (a club proof, or since the Phase
   * 23 follow-up an event organiser document), read once; the upload row and its private object
   * are then deleted (the owning module stores it sealed).
   * @param {string} uploadId @param {string} userId
   * @param {'club_proof' | 'event_organiser_doc'} [purpose]
   * @returns {Promise<Buffer | null>}
   */
  async function takeProof(uploadId, userId, purpose = 'club_proof') {
    const row = await deps.read((stores) => stores.uploads.findForUser(uploadId, userId));
    if (!row || row.purpose !== purpose || row.status !== 'uploaded') return null;
    const bytes = await storage.read(row.rawKey, row.maxBytes);
    await uow.run(({ stores }) => stores.uploads.remove(row.id));
    await storage.remove(objectsOf(row));
    return bytes;
  }

  return { createUpload, confirmUpload, create, uploadOf, takeProof };
}
