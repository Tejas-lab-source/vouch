// @ts-check
import { ServiceError } from '@vouch/contracts';
import { keys, VERIFICATION_PREFIX } from '../domain/upload.js';

/** Signed read URLs for private images last this long. */
export const PRIVATE_URL_TTL_SECONDS = 300;
const REVIEW_ALERT_HOURS = 48;

/**
 * The photo review queue (Phase 10) and private ID-card objects. Photos held for review and
 * ID images are never public: staff see them only through 5-minute signed URLs.
 * @param {Pick<import('../ports.js').MediaDeps, 'read' | 'storage' | 'privateStorage' | 'clock' | 'logger'> & { metrics?: { setGauge: (name: string, help: string, labels: Record<string, string>, value: number) => void } }} deps
 */
export function makeReview({ read, storage, privateStorage, clock, logger, metrics }) {
  /** @param {string} key */
  const signed = (key) => storage.presignGet({ key, expiresInSeconds: PRIVATE_URL_TTL_SECONDS });
  /** Where `verification/` objects are written (ADR 0146). */
  const vault = privateStorage ?? storage;
  /**
   * The bucket that holds `key`: the private one, else (an object from before
   * R2_PRIVATE_BUCKET was set) the main one, else null.
   * @param {string} key
   */
  const holderOf = async (key) => {
    if ((await vault.head(key)) !== null) return vault;
    if (vault !== storage && (await storage.head(key)) !== null) return storage;
    return null;
  };

  /** @param {string} key */
  const assertPrivateKey = (key) => {
    if (!key.startsWith(VERIFICATION_PREFIX) || key.includes('..')) {
      throw new ServiceError('VALIDATION_FAILED');
    }
  };

  return {
    /**
     * Photos waiting for a human decision, oldest first, with signed URLs of the held
     * variants.
     * @param {{ afterId: string | null, limit: number }} page
     */
    async listInReview({ afterId, limit }) {
      const rows = await read((stores) => stores.uploads.listInReview(afterId, limit));
      return Promise.all(
        rows.map(async (row) => ({
          uploadId: row.id,
          userId: row.userId,
          flaggedAt: row.flaggedAt,
          urls: {
            w400: await signed(keys.review(row.id, 'w400')),
            w1080: await signed(keys.review(row.id, 'w1080')),
          },
        })),
      );
    },

    /**
     * `media.reviewAlert` (hourly): photos in review for more than 48 hours. Sets a gauge
     * and logs an error while any exist (owner note, Phase 7 plan).
     */
    async reviewAlert() {
      const cutoff = new Date(clock.now().getTime() - REVIEW_ALERT_HOURS * 3600 * 1000);
      const overdue = await read((stores) => stores.uploads.countInReviewBefore(cutoff));
      metrics?.setGauge(
        'vouch_photo_reviews_overdue',
        'Photos in review for more than 48 hours.',
        {},
        overdue,
      );
      if (overdue > 0) logger.error({ overdue }, 'photos waiting for review over 48 hours');
      return { overdue };
    },

    /**
     * Private objects under `verification/` (ID images, reference photos, face frames; all sealed
     * since the upload fix). Upload fix (ADR 0146): they live in R2_PRIVATE_BUCKET when it is set
     * (`privateStorage`); an object written before it was set is still read, found and deleted
     * in the main bucket. Nothing here presigns an upload: verification images reach storage
     * only through the API, encrypted.
     */
    privateObjects: {
      /** @param {string} key */
      exists: async (key) => {
        assertPrivateKey(key);
        return (await holderOf(key)) !== null;
      },
      /** @param {string} key */
      signedUrl: async (key) => {
        assertPrivateKey(key);
        const holder = (await holderOf(key)) ?? vault;
        return holder.presignGet({ key, expiresInSeconds: PRIVATE_URL_TTL_SECONDS });
      },
      /** @param {readonly string[]} objectKeys */
      remove: async (objectKeys) => {
        objectKeys.forEach(assertPrivateKey);
        if (objectKeys.length === 0) return;
        await vault.remove(objectKeys);
        if (vault !== storage) await storage.remove(objectKeys);
      },
      /**
       * Reads a private object, at most `maxBytes` (safety opens sealed images with it).
       * @param {string} key @param {number} maxBytes
       */
      read: async (key, maxBytes) => {
        assertPrivateKey(key);
        const holder = (await holderOf(key)) ?? vault;
        return holder.read(key, maxBytes);
      },
      /**
       * Writes an already-encrypted private object (never served by the CDN).
       * @param {string} key @param {Buffer} body
       */
      write: async (key, body) => {
        assertPrivateKey(key);
        await vault.write(key, body, { contentType: 'application/octet-stream' });
      },
    },
  };
}
