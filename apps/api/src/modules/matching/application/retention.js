// @ts-check

/** Passes are kept 30 days (docs/data-model.md, Retention). */
export const PASS_RETENTION_MS = 30 * 24 * 3600 * 1000;
/** Phase 29 (ADR 0136, D7a): Radar passes are kept 180 days, so a passed person stays gone. */
export const RADAR_PASS_RETENTION_MS = 180 * 24 * 3600 * 1000;
export const PARTITIONS = 16;
const PURGE_BATCH = 5000;
/** Phase 34: ended Free now hours and expired waves are deleted by the nightly tick. */
export const FREE_NOW_KEEP_MS = 3600 * 1000;

/**
 * Nightly retention: the tick queues one `matching.purgePasses` per partition; each deletes
 * passes older than the cutoff in batches of 5,000 until none are left. Likes are kept. Radar
 * passes have their own cutoff of 180 days (Phase 29).
 * @param {Pick<import('../ports.js').MatchingDeps, 'uow' | 'clock'> & { addJob: (name: string, payload: unknown) => Promise<unknown> }} deps
 */
export function makeRetention({ uow, clock, addJob }) {
  return {
    async retentionTick() {
      const now = clock.now().getTime();
      const olderThan = new Date(now - PASS_RETENTION_MS).toISOString();
      const radarOlderThan = new Date(now - RADAR_PASS_RETENTION_MS).toISOString();
      for (let partition = 0; partition < PARTITIONS; partition += 1) {
        await addJob('matching.purgePasses', { partition, olderThan, radarOlderThan });
      }
      // Phase 34: nightly (this tick runs once a day), so nothing is kept past about a day.
      const freeNowPurged = await uow.run(({ stores }) =>
        stores.free.purge(new Date(now - FREE_NOW_KEEP_MS)),
      );
      return { queued: PARTITIONS, freeNowPurged };
    },
    /** @param {{ partition: number, olderThan: string, radarOlderThan?: string }} input */
    async purgePasses({ partition, olderThan, radarOlderThan }) {
      let deleted = 0;
      for (;;) {
        const n = await uow.run(({ stores }) =>
          stores.swipes.purgePasses(
            partition,
            new Date(olderThan),
            PURGE_BATCH,
            radarOlderThan ? new Date(radarOlderThan) : null,
          ),
        );
        deleted += n;
        if (n < PURGE_BATCH) return { deleted };
      }
    },
  };
}
