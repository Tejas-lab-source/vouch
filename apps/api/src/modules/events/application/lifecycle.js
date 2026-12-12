// @ts-check
import { eventApproved, ServiceError } from '@vouch/contracts';
import { AAD, COVER_PENDING_NOTE, COVER_REJECTED_NOTE } from './common.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Jobs, consumers, the feed and exports (Phase 23, ADR 0112).
 * @param {import('../ports.js').EventsDeps} deps @param {ReturnType<typeof import('./common.js').makeCommon>} common
 * @param {ReturnType<typeof import('./events.js').makeEvents>} events
 * @param {ReturnType<typeof import('./joins.js').makeJoins>} joins
 * @param {ReturnType<typeof import('./ratings.js').makeRatings>} ratings
 */
export function makeLifecycle(deps, common, events, joins, ratings) {
  const { uow, read, clock, metrics, settings, logger, pii } = deps;

  /** @param {string} id */
  const approvedAndHost = async (id) =>
    uow.run(async ({ stores }) => {
      const e = await stores.events.findForUpdate(id);
      return e
        ? [e.hostId, ...(await stores.joins.approvedOf(id)).map((/** @type {any} */ j) => j.userId)]
        : [];
    });

  /** The scheduled sweep (every ten minutes): end, remind, prompt, archive, purge, pause checks. */
  async function tick() {
    const now = clock.now();
    const done = { ended: 0, reminded: 0, prompted: 0, archived: 0, purged: 0, paused: 0 };

    for (const id of await read((/** @type {any} */ s) => s.events.toEnd(now))) {
      await uow.run(({ stores }) => stores.events.update(id, { status: 'ended', updatedAt: now }));
      done.ended += 1;
    }

    const soon = new Date(now.getTime() + settings.reminderHours * HOUR_MS);
    for (const id of await read((/** @type {any} */ s) => s.events.needReminder(now, soon))) {
      const people = await uow.run(async ({ stores }) => {
        await stores.events.update(id, { remindedAt: now });
        const e = await stores.events.find(id);
        return e ? (await stores.joins.approvedOf(id)).map((/** @type {any} */ j) => j.userId) : [];
      });
      await events.notifyAll(people, 'reminder', id, id);
      done.reminded += 1;
    }

    await joins.notifyAddressReady();

    for (const id of await read((/** @type {any} */ s) => s.events.needRatingPrompt(now))) {
      const people = await uow.run(async ({ stores }) => {
        await stores.events.update(id, { ratingPromptedAt: now });
        return (await stores.joins.approvedOf(id))
          .filter((/** @type {any} */ j) => j.attended !== false)
          .map((/** @type {any} */ j) => j.userId);
      });
      await events.notifyAll(people, 'rate_host', id, id);
      done.prompted += 1;
    }

    for (const id of await read((/** @type {any} */ s) =>
      s.events.toArchive(new Date(now.getTime() - settings.archiveDays * DAY_MS)),
    )) {
      await uow.run(({ stores }) =>
        stores.events.update(id, { status: 'archived', updatedAt: now }),
      );
      done.archived += 1;
    }

    // A private address is deleted a fixed time after the event, whatever happened to it.
    for (const id of await read((/** @type {any} */ s) =>
      s.events.addressesToPurge(new Date(now.getTime() - settings.addressPurgeHours * HOUR_MS)),
    )) {
      await uow.run(({ stores }) =>
        stores.events.update(id, { addressSealed: null, addressPurgedAt: now }),
      );
      done.purged += 1;
    }

    // Organiser documents go EVENTS_DOCUMENT_RETENTION_DAYS after the final decision.
    const due = await read((/** @type {any} */ s) => s.applications.documentsDue(now, 100));
    if (due.length > 0) {
      await deps.media.privateObjects.remove(due.map((/** @type {any} */ d) => d.key));
      await uow.run(({ stores }) =>
        stores.applications.dropDocuments(due.map((/** @type {any} */ d) => d.id)),
      );
    }

    const since = new Date(now.getTime() - settings.pauseWindowDays * DAY_MS);
    for (const hostId of await read((/** @type {any} */ s) => s.hosts.activeIds(since, 200))) {
      if (await ratings.checkPause(hostId)) done.paused += 1;
    }

    const [q, f] = await read(async (/** @type {any} */ s) =>
      Promise.all([s.events.queueStats(), s.flags.openCount()]),
    );
    metrics.setGauge(
      'vouch_events_pending_approvals',
      'Events waiting for an admin.',
      {},
      q.pending,
    );
    metrics.setGauge(
      'vouch_events_high_risk_overdue',
      'High-risk events waiting more than 24 hours.',
      {},
      q.highRiskOverdue,
    );
    metrics.setGauge('vouch_events_open_flags', 'Open rating flags.', {}, f.open);
    metrics.setGauge(
      'vouch_events_unsafe_flags_overdue',
      '"Felt unsafe" flags unreviewed for more than two hours.',
      {},
      f.unsafeOverdue,
    );
    return done;
  }

  /** Cancels what a restricted host has coming and tells the attendees (ADR 0110). @param {string} userId @param {'restricted' | 'account_deleted'} [reason] */
  async function cancelHostedEvents(userId, reason = 'restricted') {
    const ids = await read((/** @type {any} */ s) => s.events.openOfHost(userId, clock.now()));
    for (const id of ids) await events.cancelInternal(id, reason);
    return ids.length;
  }

  const consumers = {
    /**
     * `photo.approved.v1` / `photo.rejected.v1` for an event cover (follow-up). Recorded by upload
     * id under the lock an edit takes, so neither misses the other. An event waiting for its cover
     * goes on (to `live` or the admin queue) only when the check passes; a rejected or failed check
     * sends it back to the host. A live event never shows an unchecked cover.
     * @param {any} payload @param {'approved' | 'rejected'} status @param {{ tx: any, emit: any }} context
     */
    async onCover(payload, status, context) {
      if (payload.purpose !== 'event_cover') return;
      const stores = /** @type {any} */ (deps).storesFor(context.tx);
      const at = clock.now();
      await stores.covers.lock(payload.uploadId);
      const key400 = status === 'approved' ? payload.keys?.w400 : null;
      const key1080 = status === 'approved' ? payload.keys?.w1080 : null;
      const meta = status === 'approved' ? (payload.meta ?? null) : null;
      await stores.covers.record({ uploadId: payload.uploadId, status, key400, key1080, meta, at });
      for (const e of await stores.covers.eventsUsing(payload.uploadId)) {
        const waiting = e.status === 'pending_moderation' && e.afterCover !== null;
        if (status === 'approved') {
          const next = waiting ? e.afterCover : e.status;
          await stores.events.update(e.id, {
            coverKey400: key400,
            coverKey1080: key1080,
            coverMeta: meta,
            ...(waiting
              ? {
                  status: next,
                  afterCover: null,
                  reviewNote: e.reviewNote === COVER_PENDING_NOTE ? null : e.reviewNote,
                  ...(next === 'live' ? { approvedBy: 'auto' } : {}),
                }
              : {}),
            updatedAt: at,
          });
          if (waiting && next === 'live') {
            await context.emit(eventApproved, {
              eventId: e.id,
              hostId: e.hostId,
              tier: e.tier,
              by: 'auto',
              at: at.toISOString(),
            });
          }
        } else {
          await stores.events.update(e.id, {
            coverUploadId: null,
            coverKey400: null,
            coverKey1080: null,
            coverMeta: null,
            reviewNote: COVER_REJECTED_NOTE,
            ...(waiting ? { status: 'changes_requested', afterCover: null } : {}),
            updatedAt: at,
          });
        }
        metrics.count('vouch_events_cover_checks_total', 'Event cover checks applied.', {
          outcome: status,
        });
      }
    },
    /** `feature.restricted.v1` for `events_host`. @param {{ userId: string, feature: string }} p */
    async onFeatureRestricted({ userId, feature }) {
      if (feature !== 'events_host') return;
      await uow.run(({ stores }) => stores.hosts.setPaused(userId, clock.now()));
      const n = await cancelHostedEvents(userId);
      metrics.count('vouch_events_host_restrictions_total', 'Host restrictions applied.', {});
      logger.info({ cancelled: n }, 'host restricted; upcoming events cancelled');
    },
    /** `feature.restriction_lifted.v1`. @param {{ userId: string, feature: string }} p */
    async onFeatureLifted({ userId, feature }) {
      if (feature !== 'events_host') return;
      await uow.run(({ stores }) => stores.hosts.setPaused(userId, null));
    },
    /** `user.deleted.v1`: hosted upcoming events are cancelled, personal data is erased. @param {{ userId: string }} p */
    async onUserDeleted({ userId }) {
      await cancelHostedEvents(userId, 'account_deleted');
      const at = clock.now();
      const open = await read((/** @type {any} */ s) => s.joins.openOf(userId));
      // Organiser documents are private objects; they go with the account.
      const documents = await read((/** @type {any} */ s) => s.applications.documentKeysOf(userId));
      if (documents.length > 0) await deps.media.privateObjects.remove(documents);
      await uow.run(async ({ stores }) => {
        await stores.events.clearAddresses(userId, at);
        await stores.joins.erase(userId);
        await stores.hosts.erase(userId);
        await stores.covers.forget(await stores.covers.uploadsOfHost(userId));
        await stores.covers.clearOfHost(userId);
        await stores.applications.erase(userId);
        await stores.settings.erase(userId);
        await stores.ratings.anonymise(userId);
      });
      for (const eventId of open) {
        const e = await read((/** @type {any} */ s) => s.events.find(eventId));
        if (e?.status === 'live') {
          await uow.run(async ({ stores, emit }) => {
            const locked = await stores.events.findForUpdate(eventId);
            if (locked) await joins.promote({ stores, emit }, locked, at);
          });
        }
      }
    },
  };

  /**
   * Event cards for the club feed (ADR 0112): at most `EVENTS_FEED_PER_PAGE`, upcoming within two
   * weeks, only what this viewer may see, none when they hid events from the feed.
   * @param {string} viewerId
   */
  async function feedItems(viewerId) {
    if (settings.feedPerPage <= 0) return [];
    return (await feedPage(viewerId, { max: settings.feedPerPage })).cards;
  }

  /**
   * Phase 25 (ADR 0122): a page of the same eligible event cards, soonest first after a
   * (startsAt, id) position, for the unified feed. `more` says whether later events may exist.
   * Never an address; the same tiers, college, city, women-only, block, ban and hide rules.
   * @param {string} viewerId
   * @param {{ after?: { at: Date, id: string } | null, until?: Date, from?: Date, max: number }} options
   */
  async function feedPage(viewerId, options) {
    const none = { cards: /** @type {any[]} */ ([]), more: false };
    if (options.max <= 0) return none;
    try {
      const user = await deps.identity.getUser(viewerId);
      if (!user || user.status !== 'active') return none;
      const f = await common.flagsFor(user);
      if (!f.v1) return none;
      const viewer = { ...user, flags: f };
      const prefs = await read((/** @type {any} */ s) => s.settings.find(viewerId));
      if (prefs?.hideFromFeed) return none;
      const now = clock.now();
      const city = (
        await read((/** @type {any} */ s) => s.views.cityOfCollege([user.collegeId]))
      ).get(user.collegeId);
      const woman = await common.isWoman(viewerId);
      const fetch = options.max * 4;
      const rows = await read((/** @type {any} */ s) =>
        s.events.feedCandidates({
          now: options.from && options.from > now ? options.from : now,
          until: options.until ?? new Date(now.getTime() + 14 * DAY_MS),
          tiers: common.tiersOn(viewer),
          collegeId: user.collegeId,
          city: city ?? undefined,
          womenOk: woman,
          after: options.after ?? null,
          limit: fetch,
        }),
      );
      const hostIds = [...new Set(rows.map((/** @type {any} */ r) => r.hostId))];
      const [blocked, banned] = await Promise.all([
        deps.safety.blockPolicy.blockedAmong(viewerId, hostIds),
        deps.safety.bannedAmong(hostIds),
      ]);
      const hidden = new Set([...blocked, ...banned]);
      const shown = rows
        .filter((/** @type {any} */ r) => !hidden.has(r.hostId) && r.hostId !== viewerId)
        .slice(0, options.max);
      return { cards: await common.cardsOf(viewer, shown), more: rows.length === fetch };
    } catch (err) {
      logger.warn({ err: /** @type {any} */ (err)?.name }, 'events feed unavailable');
      return none;
    }
  }

  /** The person's own events data for the DPDP export (never anyone else's, never an address). @param {string} userId */
  async function exportFor(userId) {
    const [host, apps, hosted, joinsOf, rated, prefs] = await read(async (/** @type {any} */ s) =>
      Promise.all([
        s.hosts.find(userId),
        s.applications.latestOf(userId),
        s.events.ofHost(userId),
        s.joins.ofUser(userId),
        s.ratings.ofUser(userId),
        s.settings.find(userId),
      ]),
    );
    return {
      host: host
        ? {
            hostType: host.hostType,
            categories: host.categories,
            agreementVersion: host.agreementVersion,
            approvedAt: host.approvedAt.toISOString(),
          }
        : null,
      application: apps
        ? {
            status: apps.status,
            hostType: apps.hostType,
            agreementVersion: apps.agreementVersion,
            createdAt: apps.createdAt.toISOString(),
          }
        : null,
      eventsHosted: hosted.map((/** @type {any} */ e) => ({
        title: e.title,
        category: e.category,
        startsAt: e.startsAt.toISOString(),
        status: e.status,
      })),
      eventRequests: joinsOf.map((/** @type {any} */ j) => ({
        eventId: j.eventId,
        status: j.status,
        requestedAt: j.requestedAt.toISOString(),
      })),
      ratingsGiven: rated.map((/** @type {any} */ r) => ({
        eventId: r.eventId,
        stars: r.stars,
        tags: r.tags,
        at: r.at.toISOString(),
      })),
      settings: prefs
        ? {
            hideFromFeed: prefs.hideFromFeed,
            trustedContact: prefs.trustedContactSealed
              ? JSON.parse(
                  pii.open(prefs.trustedContactSealed, AAD.trusted(userId)).toString('utf8'),
                )
              : null,
          }
        : null,
    };
  }

  return { tick, consumers, feedItems, feedPage, exportFor, cancelHostedEvents, approvedAndHost };
}

export { ServiceError };
