// @ts-check
import { ServiceError } from '@vouch/contracts';
import { ImageRejected } from '../domain/errors.js';
import { otherPhotoFormat, sniffImageType } from '../domain/upload.js';

/** Verification images are kept at most this many pixels on the long edge (as profile photos). */
export const VERIFICATION_MAX_EDGE = 2048;

/**
 * Upload fix (ADR 0146): at most `limit` images are decoded at once in this process, and at most
 * `queueMax` wait; more are refused (TEMPORARILY_UNAVAILABLE) instead of filling the memory of a
 * 512 MB instance. A finished image hands its slot straight to the next one waiting.
 * @param {number} [limit] @param {number} [queueMax]
 * @returns {<T>(fn: () => Promise<T>) => Promise<T>}
 */
export function createImageSlots(limit = 2, queueMax = 8) {
  let active = 0;
  /** @type {Array<() => void>} */
  const waiting = [];
  return async (fn) => {
    if (active < limit) {
      active += 1;
    } else {
      if (waiting.length >= queueMax) {
        throw new ServiceError('TEMPORARILY_UNAVAILABLE', {
          message: 'Too many photos are being sent right now. Try again in a minute.',
        });
      }
      await new Promise((resolve) => waiting.push(() => resolve(undefined)));
    }
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  };
}

/**
 * The image type `bytes` really is, or a clear refusal: empty, over `maxBytes`, a HEIC or AVIF
 * photo, or not an image at all. The declared content type is never trusted.
 * @param {unknown} bytes  The raw request body.
 * @param {number} maxBytes
 * @returns {{ bytes: Buffer, type: 'image/jpeg' | 'image/png' | 'image/webp' }}
 */
export function checkImageBytes(bytes, maxBytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
    throw new ServiceError('UNSUPPORTED_MEDIA_TYPE', {
      message: 'Send a JPEG, PNG or WebP image.',
    });
  }
  if (bytes.length > maxBytes) throw new ServiceError('FILE_TOO_LARGE');
  const head = bytes.subarray(0, 12);
  const other = otherPhotoFormat(head);
  if (other) {
    throw new ServiceError('UNSUPPORTED_MEDIA_TYPE', {
      message: `${other.toUpperCase()} photos are not supported. Choose a JPEG, PNG or WebP photo.`,
      details: { format: other },
    });
  }
  const type = sniffImageType(head);
  if (!type) {
    throw new ServiceError('UNSUPPORTED_MEDIA_TYPE', {
      message: 'Send a JPEG, PNG or WebP image.',
    });
  }
  return { bytes, type };
}

/**
 * A storage failure as STORAGE_UNAVAILABLE. Only the error's name is logged: never the key,
 * the bytes or the message (which can quote the key).
 * @param {import('pino').Logger} logger @param {string} where @param {unknown} error
 */
export function storageFailed(logger, where, error) {
  logger.warn(
    { code: 'STORAGE_UNAVAILABLE', where, error: /** @type {any} */ (error)?.name ?? 'Error' },
    'storage write failed',
  );
  return new ServiceError('STORAGE_UNAVAILABLE', { cause: error });
}

/**
 * Upload fix (ADR 0146): images sent to the API instead of straight to storage.
 * - `prepareVerificationImage(bytes)`: checks the size and the real type, then re-encodes as a
 *   JPEG of at most 2048 px, upright and with no metadata. In memory only; the caller encrypts
 *   it before anything is stored.
 * - `uploadContent({ id, bytes })`: the bytes of a profile, club or event upload, stored where
 *   its presigned URL would have put them. Then `confirmUpload` runs as before.
 * @param {Pick<import('../ports.js').MediaDeps, 'useCase' | 'read' | 'storage' | 'images' | 'settings' | 'logger'>} deps
 * @param {<T>(fn: () => Promise<T>) => Promise<T>} [slots]
 */
export function makeDirectUploads(deps, slots = createImageSlots()) {
  const { useCase, read, storage, images, settings, logger } = deps;

  /** @param {unknown} raw @returns {Promise<Buffer>} */
  async function prepareVerificationImage(raw) {
    const { bytes } = checkImageBytes(raw, settings.uploadMaxBytes);
    if (!images.normalize) throw new Error('image processor cannot normalise');
    const normalize = images.normalize;
    return slots(async () => {
      try {
        return (await normalize(bytes, { maxEdge: VERIFICATION_MAX_EDGE })).data;
      } catch (error) {
        if (!(error instanceof ImageRejected)) throw error;
        if (error.reason === 'too_large') {
          throw new ServiceError('FILE_TOO_LARGE', { message: 'The photo has too many pixels.' });
        }
        throw new ServiceError('UNSUPPORTED_MEDIA_TYPE', {
          message: 'The photo could not be read. Choose a JPEG, PNG or WebP photo.',
        });
      }
    });
  }

  const uploadContent = useCase(
    'media.uploadContent',
    /** @param {{ id: string, bytes: unknown }} input */
    async (input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      const upload = await read((stores) => stores.uploads.findForUser(input.id, userId));
      if (!upload) throw new ServiceError('NOT_FOUND');
      if (upload.status !== 'pending') {
        throw new ServiceError('CONFLICT', { message: 'This upload is already finished.' });
      }
      const { bytes, type } = checkImageBytes(input.bytes, upload.maxBytes);
      if (type !== upload.contentType) {
        throw new ServiceError('UNSUPPORTED_MEDIA_TYPE', {
          message: 'The image is not the type the upload was started with.',
        });
      }
      try {
        await storage.write(upload.rawKey, bytes, { contentType: type });
      } catch (error) {
        throw storageFailed(logger, 'media.uploadContent', error);
      }
      return { uploadId: upload.id, stored: /** @type {const} */ (true) };
    },
  );

  return { prepareVerificationImage, uploadContent };
}
