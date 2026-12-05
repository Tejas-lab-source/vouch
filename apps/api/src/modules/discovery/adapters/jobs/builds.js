// @ts-check
import { BUILD_PRIORITY } from '../../domain/deck.js';

/**
 * Queues `discovery.buildDeck` with job id `deck-{uid}` (BullMQ ids cannot contain `:`). While
 * a build is waiting or running, further requests are dropped; finished jobs are removed at
 * once so the next refill can be queued. Builds carry a priority (first and empty decks before
 * routine refills); a waiting refill is promoted when a more urgent request for the same
 * student arrives (Phase 17, ADR 0058).
 * @param {{ jobs: import('../../../../platform/jobs.js').JobRunner }} deps
 */
export function createBuildQueue({ jobs }) {
  return {
    /** @param {string} userId @param {'initial' | 'refill' | 'eligibility_changed'} reason */
    enqueueBuild: async (userId, reason) => {
      const priority = new Map(Object.entries(BUILD_PRIORITY)).get(reason) ?? BUILD_PRIORITY.refill;
      const job = await jobs.add(
        'discovery.buildDeck',
        { userId, reason },
        { jobId: `deck-${userId}`, priority, removeOnComplete: true, removeOnFail: true },
      );
      // The id already existed: promote it when this request is more urgent.
      if ((job.opts.priority ?? priority) > priority) {
        await job.changePriority({ priority }).catch(() => {});
      }
    },
  };
}
