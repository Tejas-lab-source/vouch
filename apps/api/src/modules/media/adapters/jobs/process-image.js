// @ts-check

/**
 * Processor for `media.processImage` (queue `media`, concurrency `IMAGE_WORKER_CONCURRENCY`).
 * Infrastructure errors are retried with backoff; on the last attempt the upload is rejected
 * as `processing_failed`, so the user is told instead of waiting forever. Phase 33: when only
 * the content check (the moderation provider) keeps failing, the last attempt sends the photo
 * to a person instead (`processUpload` with `lastAttempt`).
 * @param {{
 *   processing: ReturnType<typeof import('../../application/process.js').makeProcessing>,
 *   logger: import('pino').Logger,
 * }} deps
 */
export function processImageJob({ processing, logger }) {
  return async (/** @type {import('bullmq').Job<{ uploadId: string }>} */ job) => {
    const lastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    try {
      return {
        outcome: await processing.processUpload({ uploadId: job.data.uploadId }, { lastAttempt }),
      };
    } catch (error) {
      if (!lastAttempt) throw error;
      logger.error({ err: error, uploadId: job.data.uploadId }, 'image processing failed');
      return {
        outcome: await processing.rejectAndClean(job.data.uploadId, 'processing_failed'),
      };
    }
  };
}
