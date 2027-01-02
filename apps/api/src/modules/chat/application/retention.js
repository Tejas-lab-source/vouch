// @ts-check

/** Messages are kept until a conversation has been closed for 30 days (docs/data-model.md). */
export const CLOSED_RETENTION_MS = 30 * 24 * 3600 * 1000;
const BATCH = 5000;

/**
 * Nightly `chat.retentionTick`: deletes messages of conversations closed more than 30 days ago,
 * 5,000 per statement.
 *
 * Phase 27: then, only when `CHAT_RETENTION_DAYS` is set (`settings.retentionDays`), deletes
 * messages older than that many days in any conversation, skipping conversations where either
 * person is under a legal hold. Unset (the default) keeps messages of open conversations forever,
 * as before; the period is the owner's and the lawyer's decision (docs/ops/database.md).
 * Phase 34: also deletes Meet here statuses of plans that are over (kept at most about a day).
 * @param {Pick<import('../ports.js').ChatDeps, 'uow' | 'clock'> & { settings?: { retentionDays?: number | null }, purgeMeetStatuses?: () => Promise<number> }} deps
 */
export function makeChatRetention({ uow, clock, settings, purgeMeetStatuses }) {
  return async function purgeClosed() {
    const meetStatuses = purgeMeetStatuses ? await purgeMeetStatuses() : 0;
    const olderThan = new Date(clock.now().getTime() - CLOSED_RETENTION_MS);
    let deleted = 0;
    for (;;) {
      const n = await uow.run(async ({ stores }) => {
        // Phase 22: games of closed conversations follow the messages' retention.
        await stores.games.purgeClosed(olderThan, BATCH);
        // Phase 34: meeting plans follow the chat's retention too.
        await stores.meetPlans.purgeClosed(olderThan, BATCH);
        return stores.messages.purgeClosed(olderThan, BATCH);
      });
      deleted += n;
      if (n < BATCH) break;
    }
    const days = settings?.retentionDays ?? null;
    if (!days) return { deleted, aged: 0, meetStatuses };
    const cutoff = new Date(clock.now().getTime() - days * 24 * 3600 * 1000);
    let aged = 0;
    for (;;) {
      const n = await uow.run(({ stores }) => stores.messages.purgeOlderThan(cutoff, BATCH));
      aged += n;
      if (n < BATCH) return { deleted, aged, meetStatuses };
    }
  };
}
