// @ts-check
import { discoverySignals } from '@vouch/contracts';
import { KIND, kindName, partitionStart, rowTime } from '../domain/interactions.js';

/** Impression rows and held rows are deleted in batches this size (short transactions). */
const DELETE_BATCH = 5000;
const DAY_MS = 24 * 3600 * 1000;
/** Deduplication window of one client signal for one card (ADR 0055). */
const SIGNAL_DEDUPE_SECONDS = 24 * 3600;

/**
 * Interaction tracking (Phase 16, ADRs 0054–0056): the consumers that turn events into
 * `discovery.interactions` rows, the signals route's use case, the export, and the daily
 * maintenance. Nothing here changes who is shown to whom.
 * @param {import('../ports.js').DiscoveryDeps & import('../ports.js').TrackingDeps} deps
 */
export function makeInteractions(deps) {
  const { useCase, uow, decks, identity, flags, rateLimiter, metrics, tracking, read, marks } =
    deps;
  const { clock, logger } = deps;

  /** The kill switch (`recs.tracking`, owner decision D5): the flag, or the env default. */
  const enabled = () =>
    flags.isEnabledOr('recs.tracking', {}, tracking.enabledByDefault).catch(() => false);

  /** @param {{ kind: number }[]} rows */
  const countWritten = (rows) => {
    /** @type {Map<number, number>} */
    const byKind = new Map();
    for (const row of rows) byKind.set(row.kind, (byKind.get(row.kind) ?? 0) + 1);
    for (const [kind, n] of byKind) {
      metrics.count(
        'vouch_interactions_written_total',
        'Interaction rows written, by kind (Phase 16).',
        { kind: kindName(kind) },
        n,
      );
    }
  };

  /**
   * Writes rows through the consumer's own transaction, unless tracking is off. Records how far
   * behind the event was (consumer lag).
   * @param {import('../adapters/pg/stores.js').InteractionRow[]} rows
   * @param {{ stores: ReturnType<typeof import('../adapters/pg/stores.js').createDiscoveryStores> }} scope
   * @param {string | Date} eventTime
   */
  async function write(rows, { stores }, eventTime) {
    if (rows.length === 0 || !(await enabled())) return;
    await stores.interactions.insertMany(rows);
    countWritten(rows);
    metrics.setGauge(
      'vouch_interactions_lag_seconds',
      'Seconds between the newest handled interaction event and its handling.',
      {},
      Math.max(0, (clock.now().getTime() - new Date(eventTime).getTime()) / 1000),
    );
  }

  /** @param {string | Date} at */
  const at = (at) => rowTime(at, clock.now());

  const consumers = {
    /** `deck.served.v1`: one impression per card. @param {any} p @param {any} scope */
    async onDeckServed(p, scope) {
      const time = at(p.servedAt);
      await write(
        p.targetIds.map((/** @type {string} */ targetId, /** @type {number} */ i) => ({
          userId: p.viewerId,
          targetId,
          kind: KIND.impression,
          position: p.positions?.at(i) ?? null,
          deckBuildId: p.deckBuildId ?? null,
          slot: p.slots?.at(i) ?? null,
          at: time,
        })),
        scope,
        p.servedAt,
      );
    },
    /** `swipe.recorded.v1`. @param {any} p @param {any} scope */
    async onSwipeRecorded(p, scope) {
      // Phase 18: a Radar wave is not a deck swipe; it is kept apart for later (not used now).
      if (p.source === 'radar') return;
      await write(
        [
          {
            userId: p.swiperId,
            targetId: p.targetId,
            kind: p.direction === 'like' ? KIND.like : KIND.pass,
            at: at(p.swipedAt),
          },
        ],
        scope,
        p.swipedAt,
      );
    },
    /** `discovery.signals.v1`. @param {any} p @param {any} scope */
    async onSignals(p, scope) {
      const time = at(p.at);
      await write(
        p.signals.map((/** @type {any} */ s) => ({
          userId: p.viewerId,
          targetId: s.targetId,
          kind: s.kind === 'profile_open' ? KIND.profile_open : KIND.photos_viewed_3plus,
          dwell: s.dwell ?? null,
          at: time,
        })),
        scope,
        p.at,
      );
    },
    /** `match.created.v1`: one row for each of the two people. @param {any} p @param {any} scope */
    async onMatchCreated(p, scope) {
      const time = at(p.createdAt);
      await write(
        [
          { userId: p.userLow, targetId: p.userHigh, kind: KIND.match, at: time },
          { userId: p.userHigh, targetId: p.userLow, kind: KIND.match, at: time },
        ],
        scope,
        p.createdAt,
      );
    },
    /**
     * `match.unmatched.v1`: only when a person ended it (a block, ban or deletion is not an
     * unmatch). @param {any} p @param {any} scope
     */
    async onMatchUnmatched(p, scope) {
      if (!p.unmatchedBy) return;
      const other = p.unmatchedBy === p.userLow ? p.userHigh : p.userLow;
      await write(
        [{ userId: p.unmatchedBy, targetId: other, kind: KIND.unmatch, at: at(p.unmatchedAt) }],
        scope,
        p.unmatchedAt,
      );
    },
    /** `user.blocked.v1`. @param {any} p @param {any} scope */
    async onUserBlocked(p, scope) {
      await write(
        [{ userId: p.blockerId, targetId: p.blockedId, kind: KIND.block, at: at(p.blockedAt) }],
        scope,
        p.blockedAt,
      );
    },
    /** `conversation.milestone.v1`: counts only. @param {any} p @param {any} scope */
    async onMilestone(p, scope) {
      const kind = p.milestone === 'both_replied' ? KIND.both_replied : KIND.ten_messages;
      const time = at(p.at);
      await write(
        [
          { userId: p.userA, targetId: p.userB, kind, at: time },
          { userId: p.userB, targetId: p.userA, kind, at: time },
        ],
        scope,
        p.at,
      );
    },
    /** `user.deleted.v1`: every row about the person is erased (ADR 0056). @param {any} p @param {any} scope */
    async onUserDeleted(p, { stores }) {
      await stores.interactions.removeForUser(p.userId);
    },
  };

  /**
   * `POST /v1/discovery/signals` (ADR 0055). Only cards this viewer was served count, each once
   * a day; everything else is dropped and counted, never stored. The accepted batch goes out as
   * one event, so a crash never leaves a half-written batch.
   */
  const postSignals = useCase(
    'discovery.postSignals',
    /** @param {{ signals: { targetId: string, kind: 'profile_open' | 'photos_viewed_3plus', dwell?: number }[] }} input */
    async (input, ctx) => {
      const viewerId = /** @type {string} */ (ctx.actor?.userId);
      if (!(await enabled())) return { accepted: 0 };
      const drop = (/** @type {string} */ reason, n = 1) =>
        metrics.count('vouch_signals_dropped_total', 'Client signals not stored.', { reason }, n);
      if (input.signals.length > tracking.batchMax) {
        drop('oversized', input.signals.length);
        return { accepted: 0 };
      }
      // Fails closed: when the limiter is down nothing is accepted (a refusal, not a pass).
      await rateLimiter.hit(
        [{ key: `signals:${viewerId}`, max: tracking.perMinute, windowMs: 60_000 }],
        { failClosed: true },
      );
      const users = await identity.getUsersByPublicIds([
        ...new Set(input.signals.map((s) => s.targetId)),
      ]);
      const internal = new Map(users.map((u) => [u.publicId, u.id]));
      /** @type {{ targetId: string, kind: 'profile_open' | 'photos_viewed_3plus', dwell?: 1 | 2 | 3 }[]} */
      const accepted = [];
      for (const signal of input.signals) {
        const targetId = internal.get(signal.targetId);
        if (!targetId || targetId === viewerId) {
          drop('unknown_target');
        } else if (!(await decks.wasServed(viewerId, targetId))) {
          drop('not_served');
        } else if (
          !(await marks.firstTime(
            `discovery:sig:${viewerId}:${targetId}:${signal.kind}`,
            SIGNAL_DEDUPE_SECONDS,
          ))
        ) {
          drop('duplicate');
        } else {
          accepted.push({
            targetId,
            kind: signal.kind,
            ...(signal.dwell === 1 || signal.dwell === 2 || signal.dwell === 3
              ? { dwell: signal.dwell }
              : {}),
          });
        }
      }
      if (accepted.length > 0) {
        await uow.run(({ emit }) =>
          emit(discoverySignals, {
            viewerId,
            signals: accepted,
            at: clock.now().toISOString(),
          }),
        );
      }
      return { accepted: accepted.length };
    },
    { idempotent: true },
  );

  /**
   * The user's part of their data export: what we recorded about their own activity, with the
   * other person as a public id (never an internal id), newest first, capped.
   * @param {string} userId
   */
  async function exportFor(userId) {
    const rows = await read((stores) => stores.interactions.forUser(userId, 20_000));
    const others = [...new Set(rows.map((r) => r.targetId))];
    const publicIds = new Map(
      (others.length > 0 ? await identity.getUsersByIds(others) : []).map((u) => [
        u.id,
        u.publicId,
      ]),
    );
    return {
      counts: await activityCounts(userId),
      interactions: rows.map((r) => ({
        kind: kindName(r.kind),
        userId: publicIds.get(r.targetId) ?? null,
        ...(r.dwell ? { dwell: r.dwell } : {}),
        at: new Date(r.createdAt).toISOString(),
      })),
    };
  }

  /** Counts by kind of one person's rows, for the lawful `activity` scope (no other person is named). @param {string} userId */
  async function activityCounts(userId) {
    const rows = await read((stores) => stores.interactions.countsForUser(userId));
    return Object.fromEntries(rows.map((r) => [kindName(r.kind), Number(r.n)]));
  }

  /**
   * The daily job (ADR 0054). Order matters: partitions ahead first (writes must never fail for
   * want of one), then held rows are copied out of every partition about to be dropped, then
   * the partitions are dropped, then impressions are trimmed, then released holds expire.
   */
  async function maintenance() {
    const now = clock.now();
    const created = await uow.run(({ stores }) =>
      stores.maintenance.ensurePartitions(tracking.partitionsAhead),
    );
    const heldIds = await uow.run(({ stores }) => stores.maintenance.heldUserIds());
    const partitions = await uow.run(({ stores }) => stores.maintenance.partitions());
    const cutoff = new Date(now.getTime() - tracking.retentionDays * DAY_MS);
    const impressionCutoff = new Date(now.getTime() - tracking.impressionRetentionDays * DAY_MS);
    let dropped = 0;
    let copied = 0;
    let impressionsDeleted = 0;
    for (const name of partitions) {
      const start = partitionStart(name);
      if (!start) continue;
      const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
      if (end <= cutoff) {
        // One transaction: held rows are copied and the partition dropped together.
        const done = await uow.run(async ({ stores }) => {
          const n = await stores.maintenance.copyHeld(name, heldIds);
          const gone = await stores.maintenance.dropPartition(name, cutoff);
          if (!gone) throw new Error(`partition ${name} was not dropped`);
          return n;
        });
        copied += done;
        dropped += 1;
      } else if (start < impressionCutoff) {
        for (;;) {
          const n = await uow.run(({ stores }) =>
            stores.maintenance.deleteOldImpressions(name, impressionCutoff, heldIds, DELETE_BATCH),
          );
          impressionsDeleted += n;
          if (n < DELETE_BATCH) break;
        }
      }
    }
    let released = 0;
    for (;;) {
      const n = await uow.run(({ stores }) =>
        stores.maintenance.releaseHeld(cutoff, heldIds, DELETE_BATCH),
      );
      released += n;
      if (n < DELETE_BATCH) break;
    }
    const sizes = await uow.run(({ stores }) => stores.maintenance.partitionSizes());
    for (const size of sizes) {
      metrics.setGauge(
        'vouch_interactions_partition_bytes',
        'Size of each monthly interaction partition, in bytes.',
        { partition: size.name },
        size.bytes,
      );
      metrics.setGauge(
        'vouch_interactions_partition_rows',
        'Estimated rows in each monthly interaction partition.',
        { partition: size.name },
        size.rows,
      );
    }
    logger.info(
      { created, dropped, copied, impressionsDeleted, released },
      'interactions maintenance',
    );
    return { created, dropped, copied, impressionsDeleted, released };
  }

  return { consumers, postSignals, exportFor, activityCounts, maintenance };
}
