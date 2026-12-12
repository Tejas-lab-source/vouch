// @ts-check
import { BUILD_PRIORITY } from '../../domain/deck.js';

/**
 * Queues `discovery.buildDeck` with job id `deck-{uid}` (BullMQ ids cannot contain `:`). While
 * a build is waiting or running, further requests are dropped; finished jobs are removed at
 * once so the next refill can be queued. Builds carry a priority (first and empty decks before
 * routine refills); a waiting refill is promoted when a more urgent request for the same
 * student arrives (Phase 17, ADR 0058).
 * @param {{ jobs: import('../../../../platform/jobs.js').JobRunner, debounceSeconds?: number }} deps
 */
export function createBuildQueue({ jobs, debounceSeconds = 30 }) {
  return {
    /** @param {string} userId @param {keyof typeof BUILD_PRIORITY} reason */
    enqueueBuild: async (userId, reason) => {
      const priority = new Map(Object.entries(BUILD_PRIORITY)).get(reason) ?? BUILD_PRIORITY.refill;
      // Phase 24 (ADR 0120): ranking-only edits wait a little, so a burst of edits in the
      // completion hub coalesces into one build (same job id). The build reads the profile when
      // it runs, so the last edit always counts.
      const delay = reason === 'profile_tuned' ? debounceSeconds * 1000 : 0;
      const job = await jobs.add(
        'discovery.buildDeck',
        { userId, reason },
        {
          jobId: `deck-${userId}`,
          priority,
          removeOnComplete: true,
          removeOnFail: true,
          ...(delay > 0 ? { delay } : {}),
        },
      );
      // The id already existed: promote it when this request is more urgent. A delayed
      // (coalescing) build is started now when something urgent arrives.
      if ((job.opts.priority ?? priority) > priority) {
        await job.changePriority({ priority }).catch(() => {});
      }
      if (delay === 0 && (job.opts.delay ?? 0) > 0) {
        await job.promote?.().catch(() => {});
      }
    },
  };
}
