// @ts-check
import { ApiError } from '@vouch/api-client';
import { fitWithin } from '@vouch/features-core';

/** Formats the server accepts (`ImageContentType`). */
const ACCEPTED = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const ACCEPT_ATTRIBUTE = [...ACCEPTED].join(',');
/** iPhone photos. Safari can decode them, so they are tried and re-encoded as JPEG. */
const HEIC = new Set(['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence']);

/** @param {string} code @param {Record<string, unknown>} [details] */
const refused = (code, details) =>
  new ApiError({ code, message: 'The photo cannot be used.', status: 0, details });

/**
 * Resizes a picked image to at most 2048 px on the long edge and re-encodes it as JPEG
 * (quality 0.9). Re-encoding through a canvas drops all metadata, including GPS location.
 * `imageOrientation: 'from-image'` applies the EXIF rotation first. Upload fix (ADR 0146): a
 * HEIC photo is decoded where the browser can (Safari) and sent as JPEG; elsewhere, and for any
 * file that is not an image, the error says why (`UNSUPPORTED_MEDIA_TYPE`, `IMAGE_UNREADABLE`).
 * @param {File} file
 * @returns {Promise<import('@vouch/features-core').PreparedImage>}
 */
export async function prepareImage(file) {
  const heic = HEIC.has(file.type) || /\.hei[cf]$/i.test(file.name ?? '');
  if (!ACCEPTED.has(file.type) && !heic && file.type !== '') {
    throw refused('UNSUPPORTED_MEDIA_TYPE');
  }
  /** @type {ImageBitmap} */
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw heic
      ? refused('UNSUPPORTED_MEDIA_TYPE', { format: 'heic' })
      : refused('IMAGE_UNREADABLE');
  }
  const { width, height } = fitWithin(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no 2d canvas');
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', 0.9),
  );
  return {
    body: blob,
    contentType: 'image/jpeg',
    sizeBytes: /** @type {Blob} */ (blob).size,
    width,
    height,
  };
}

/** @type {import('@vouch/features-core').PhotoIo} */
export const webPhotoIo = { prepare: prepareImage };
