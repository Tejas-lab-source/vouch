// @ts-check
import { gossipPostHidden } from '@vouch/contracts';

const DAY_MS = 86_400_000;
/** A post still `pending` after this long never got its Layer 2 answer: it is held. */
const STALE_PENDING_MS = 15 * 60_000;

/**
 * Gossip's background work and the rest of its lifecycle: expiry, purge, re-scan, queue gauges,
 * the consumers of account and restriction events, the export and the club-feed items
 * (ADRs 0076, 0077).
 * @param {import('../ports.js').GossipDeps} deps
 * @param {ReturnType<typeof import('./posts.js').makeGossip>} gossip
 * @param {ReturnType<typeof import('./staff.js').makeStaff>} staff
 */
export function makeLifecycle(deps, gossip, staff) {
  const { uow, read, storesFor, identity, safety, flags, clock, metrics, logger, settings } = deps;
  const { layer1 } = gossip;

  /** Queue sizes for the alerts: urgent, held, hidden, and the age of the oldest held post. */
  async function publishGauges() {
    const stats = await read((stores) => stores.posts.queueStats(clock.now()));
    metrics.setGauge(
      'vouch_gossip_urgent_queue',
      'Urgent Gossip posts waiting for staff.',
      {},
      stats.urgent,
    );
    metrics.setGauge('vouch_gossip_review_queue', 'Gossip posts held for review.', {}, stats.held);
    metrics.setGauge(
      'vouch_gossip_hidden_posts',
      'Live Gossip posts hidden for review.',
      {},
      stats.hidden,
    );
    metrics.setGauge(
      'vouch_gossip_oldest_held_seconds',
      'Age of the oldest Gossip post waiting for review.',
      {},
      Math.max(0, stats.oldest),
    );
    return stats;
  }

  /** Every 10 minutes: expire, hold what was never checked, publish the gauges. */
  async function tick() {
    const now = clock.now();
    const expired = await uow.run(({ stores }) =>
      stores.posts.expireDue(
        now,
        new Date(now.getTime() + settings.purgeDays * DAY_MS),
        new Date(now.getTime() + settings.legalRetentionDays * DAY_MS),
      ),
    );
    const stale = await read((stores) =>
      stores.posts.stalePending(new Date(now.getTime() - STALE_PENDING_MS), 200),
    );
    for (const { id } of stale) {
      const row = await read((stores) => stores.posts.find(id));
      if (row?.status === 'pending') await gossip.holdPending(row, 'stale');
    }
    await publishGauges();
    return { expired, held: stale.length };
  }

  /** Daily: purge what is due (never under a hold) and re-check every nickname. */
  async function nightly() {
    const now = clock.now();
    const purged = await uow.run(({ stores }) => stores.posts.purgeDue(now));
    const nicknames = await read((stores) => stores.nicknames.allTexts());
    let collisions = 0;
    for (const nickname of nicknames)
      collisions += await staff.validateAgainstColleges(nickname.id, nickname.text);
    return { purged, collisions };
  }

  /**
   * After a blocklist or nickname change: live posts not yet checked against `version` are
   * checked again; any that now break a rule are hidden and wait for review. If the data cannot
   * be loaded the job fails and is retried (nothing is marked checked).
   * @param {{ version: number }} payload
   */
  async function rescan({ version }) {
    let afterId = /** @type {string | null} */ (null);
    let hidden = 0;
    for (;;) {
      const rows = await read((stores) => stores.posts.toRescan(version, afterId, 200));
      if (rows.length === 0) break;
      for (const row of rows) {
        afterId = row.id;
        if (row.status !== 'live') continue; // pending posts are re-checked when they publish
        const result = await layer1.check(row.collegeId, row.body);
        if (result.unavailable) throw new Error('gossip rescan data unavailable');
        const bad = result.hit !== null || result.identity.length > 0;
        await uow.run(async ({ stores, emit }) => {
          if (bad && (await stores.posts.hide(row.id, 'rescan'))) {
            hidden += 1;
            await emit(gossipPostHidden, {
              postId: row.id,
              reason: 'rescan',
              at: clock.now().toISOString(),
            });
          }
          await stores.posts.setChecked(row.id, version);
        });
      }
    }
    metrics.count('vouch_gossip_rescan_hidden_total', 'Posts hidden by a re-scan.', {}, hidden);
    return { hidden };
  }

  /**
   * Restores a person's hidden posts only when nothing limits them any more.
   * @param {ReturnType<typeof deps.storesFor>} stores @param {string} userId
   */
  async function unhideIfClear(stores, userId) {
    if (await safety.isBanned(userId)) return;
    if ((await safety.restrictions.restrictedAmong([userId], 'gossip')).length > 0) return;
    await stores.posts.unhideByAuthor(userId);
  }

  /** Erases everything of a person except posts under a legal hold. @param {ReturnType<typeof deps.storesFor>} stores @param {string} userId */
  async function eraseAll(stores, userId) {
    await stores.posts.eraseByAuthor(userId);
    await stores.reactions.eraseByUser(userId);
    await stores.reports.eraseByReporter(userId);
    await stores.settings.erase(userId);
  }

  const consumers = {
    /** `feature.restricted.v1`: a Gossip restriction hides the person's live posts. @param {{ userId: string, feature: string }} p @param {{ tx: any }} c */
    async onFeatureRestricted({ userId, feature }, { tx }) {
      if (feature === 'gossip') await storesFor(tx).posts.hideByAuthor(userId, 'restriction');
    },
    /** `feature.restriction_lifted.v1`. @param {{ userId: string, feature: string }} p @param {{ tx: any }} c */
    async onRestrictionLifted({ userId, feature }, { tx }) {
      if (feature === 'gossip') await unhideIfClear(storesFor(tx), userId);
    },
    /** `user.banned.v1` and `user.erasure_deferred.v1`. @param {{ userId: string }} p @param {{ tx: any }} c */
    async onUserGoneQuiet({ userId }, { tx }) {
      await storesFor(tx).posts.hideByAuthor(userId, 'restriction');
    },
    /** `user.unbanned.v1`. @param {{ userId: string }} p @param {{ tx: any }} c */
    async onUserUnbanned({ userId }, { tx }) {
      await unhideIfClear(storesFor(tx), userId);
    },
    /** `user.gossip_consent_withdrawn.v1` and `user.deleted.v1`. @param {{ userId: string }} p @param {{ tx: any }} c */
    async onUserErased({ userId }, { tx }) {
      await eraseAll(storesFor(tx), userId);
    },
  };

  /**
   * The DPDP export of a person's own Gossip data (ADR 0072): their posts and state, their
   * settings and counts. Nothing about anyone else.
   * @param {string} userId
   */
  async function exportFor(userId) {
    return read(async (stores) => {
      const [posts, settingsRow, reactions, reports] = await Promise.all([
        stores.posts.exportByAuthor(userId),
        stores.settings.find(userId),
        stores.reactions.countByUser(userId),
        stores.reports.byReporter(userId),
      ]);
      return {
        posts: posts.map((p) => ({
          id: p.id,
          nickname: p.nickname,
          body: p.body,
          status: p.status,
          createdAt: new Date(p.createdAt).toISOString(),
          liveAt: p.liveAt ? new Date(p.liveAt).toISOString() : null,
          expiresAt: p.expiresAt ? new Date(p.expiresAt).toISOString() : null,
        })),
        hideFromFeed: settingsRow?.hideFromFeed ?? false,
        reactions,
        reports: reports.length,
      };
    });
  }

  /**
   * Lawful-request scope (ADR 0072): what the author wrote, with its state, and what they
   * reacted to or reported (counts). Only the admin lawful tool calls this.
   * @param {string} userId
   */
  async function lawfulExport(userId) {
    return read(async (stores) => {
      const posts = await stores.posts.exportByAuthor(userId);
      return {
        posts: posts.map((p) => ({
          id: p.id,
          nickname: p.nickname,
          body: p.body,
          status: p.status,
          category: p.category ?? null,
          legalHold: Boolean(p.legalHold),
          createdAt: new Date(p.createdAt).toISOString(),
        })),
        reactions: await stores.reactions.countByUser(userId),
        reports: (await stores.reports.byReporter(userId)).length,
      };
    });
  }

  /** @type {Map<string, { at: number, rows: any[] }>} */
  const feedCache = new Map();

  /**
   * Gossip items for the club feed (ADR 0077): live posts of the viewer's college that went
   * live at least the delay ago, ranked by unique reactors damped by age, capped. Empty when
   * the flag is off, the viewer hid Gossip or is restricted. No author appears.
   * @param {{ userId: string, collegeId: string }} viewer @param {number} room  How many the caller can place.
   * @param {{ order?: 'trending' | 'newest', after?: { at: Date, id: string } | null, since?: Date | null, max?: number }} [options]
   *   Phase 25 (ADRs 0122, 0125): `newest` pages the same eligible posts newest first after a
   *   (liveAt, id) position (the unified feed); `since` keeps posts that went live after it
   *   (trending tea); `max` replaces GOSSIP_FEED_PER_PAGE as the cap.
   */
  async function feedItems(viewer, room, options = {}) {
    const cap = Math.min(options.max ?? settings.feedPerPage, Math.max(0, room));
    if (cap === 0) return [];
    const user = await identity.getUser(viewer.userId);
    if (!user || user.status !== 'active') return [];
    const on = await flags.isEnabledOr(
      'gossip.v1',
      { userId: user.id, publicId: user.publicId, collegeId: user.collegeId },
      settings.enabled,
    );
    if (!on) return [];
    if ((await safety.restrictions.restrictedAmong([viewer.userId], 'gossip')).length > 0)
      return [];
    const now = clock.now();
    const own = await read((stores) => stores.settings.find(viewer.userId));
    if (own?.hideFromFeed) return [];

    const cached = feedCache.get(viewer.collegeId);
    /** @type {any[]} */
    let rows;
    if (cached && now.getTime() - cached.at < settings.feedCacheSeconds * 1000) {
      rows = cached.rows;
    } else {
      rows = await read((stores) =>
        stores.posts.feedCandidates({
          collegeId: viewer.collegeId,
          viewerId: '00000000-0000-0000-0000-000000000000',
          now,
          olderThan: new Date(now.getTime() - settings.feedDelayMinutes * 60_000),
          limit: 60,
        }),
      );
      feedCache.set(viewer.collegeId, { at: now.getTime(), rows });
    }
    // Per-viewer filters: the viewer's own reports, blocked authors, expired since the cache.
    const reported = new Set(
      await read((stores) =>
        stores.reports.reportedAmong(
          viewer.userId,
          rows.map((r) => r.id),
        ),
      ),
    );
    const blocked = new Set(
      rows.length > 0
        ? await safety.blockPolicy.blockedAmong(viewer.userId, [
            ...new Set(rows.map((r) => /** @type {string} */ (r.authorId))),
          ])
        : [],
    );
    const after = options.after ?? null;
    const since = options.since ?? null;
    const eligible = rows.filter(
      (r) =>
        !reported.has(r.id) &&
        !blocked.has(r.authorId) &&
        (!r.expiresAt || new Date(r.expiresAt) > now) &&
        (!since || new Date(r.liveAt) >= since) &&
        (!after ||
          new Date(r.liveAt).getTime() < after.at.getTime() ||
          (new Date(r.liveAt).getTime() === after.at.getTime() && r.id < after.id)),
    );
    const newest =
      options.order === 'newest'
        ? [...eligible]
            .sort(
              (a, b) =>
                new Date(b.liveAt).getTime() - new Date(a.liveAt).getTime() ||
                (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
            )
            .slice(0, cap)
        : null;
    const ranked = (newest ?? eligible)
      .map((r) => {
        const ageHours = Math.max(0, (now.getTime() - new Date(r.liveAt).getTime()) / 3_600_000);
        return { r, score: r.reactors / (1 + ageHours / 24) };
      })
      .sort(
        (a, b) =>
          b.score - a.score || new Date(b.r.liveAt).getTime() - new Date(a.r.liveAt).getTime(),
      )
      .slice(0, cap)
      .map((x) => x.r);
    if (newest) ranked.splice(0, ranked.length, ...newest);
    if (ranked.length === 0) return [];
    return read(async (stores) => {
      const ids = ranked.map((r) => r.id);
      const [counts, mine] = await Promise.all([
        gossip.countsOf(stores, ids),
        stores.reactions.mine(viewer.userId, ids),
      ]);
      const myBy = new Map(mine.map((m) => [m.postId, m.reaction]));
      return ranked.map((r) => ({
        id: r.id,
        nickname: r.nickname,
        body: r.body,
        postedAt: new Date(r.liveAt).toISOString(),
        reactions: counts.get(r.id) ?? gossip.zeroCounts(),
        myReaction: myBy.get(r.id) ?? null,
        mine: r.authorId === viewer.userId,
      }));
    });
  }

  return {
    tick,
    nightly,
    rescan,
    consumers,
    exportFor,
    lawfulExport,
    feedItems,
    publishGauges,
    identity,
    logger,
  };
}
