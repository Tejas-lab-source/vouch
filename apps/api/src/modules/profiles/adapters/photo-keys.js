// @ts-check
import { createHash } from 'node:crypto';
import { PRIVATE_PHOTO_PREFIX } from '../domain/privacy.js';

/** `photos/{random}/{id}_{width}.webp` or `private-photos/...`: the file name part. */
const baseName = (/** @type {string} */ key) => key.slice(key.lastIndexOf('/') + 1);

/**
 * The key a photo variant gets in its new home. Derived from the old key and the destination, so
 * a retry after a crash writes to the same new object instead of leaving an orphan (ADR 0082).
 * @param {string} oldKey @param {'public' | 'private'} target
 */
export function movedKey(oldKey, target) {
  const random = createHash('sha256').update(`${oldKey}>${target}`).digest().subarray(0, 16);
  const prefix = target === 'private' ? PRIVATE_PHOTO_PREFIX : 'photos/';
  return `${prefix}${random.toString('base64url')}/${baseName(oldKey)}`;
}
