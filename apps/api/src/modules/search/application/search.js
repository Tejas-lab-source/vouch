// @ts-check
import {
  searchAnomaly,
  searchDiscoverabilityChanged,
  SEARCH_LIMITS,
  ServiceError,
} from '@vouch/contracts';
import { recordAudit } from '../../../platform/uow.js';
import { canonicalOf, filterCount, parseQuery, QUERY_HINT } from '../domain/query.js';
import { searchDiscoverable } from '../domain/visibility.js';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** Candidates read from Postgres before eligibility (the cut when more match). */
const CANDIDATE_CAP = 300;
/** How long the people a person was shown stay likable (ADR 0093). */
const SHOWN_TTL_S = 3600;

/**
 * Search shows a first name only, on every card (a public profile's full card has the whole name).
 * @param {any} card
 */
const firstNameOnly = (card) => ({ ...card, name: String(card.name).split(' ')[0] });

/** The one answer a like ever gets. */
const LIKE_ANSWER = Object.freeze({ ok: /** @type {const} */ (true) });

/**
 * People Search (Phase 21, ADRs 0087 to 0094).
 * @param {import('../ports.js').SearchDeps} deps
 */
export function makeSearch(deps) {
  const { useCase, uow, read, storesFor, identity, discovery, profiles, matching, safety } = deps;
  const { flags, metrics, rateLimiter, redis, crypto, clock, newId, settings, logger } = deps;

  const FEATURE = 'search';
  /** @param {{ id: string, publicId: string, collegeId: string }} user */
  const subjectOf = (user) => ({
    userId: user.id,
    publicId: user.publicId,
    collegeId: user.collegeId,
  });

  /**
   * The signed-in user, active, with Search on for them. FEATURE_DISABLED otherwise.
   * @param {any} ctx
   */
  async function gate(ctx) {
    const userId = /** @type {string} */ (ctx.actor?.userId);
    const user = await identity.getUser(userId);
    if (!user || user.status !== 'active') throw new ServiceError('FORBIDDEN');
    const on = await flags.isEnabledOr('search.v1', subjectOf(user), settings.enabled);
    if (!on || !crypto.ready) throw new ServiceError('FEATURE_DISABLED');
    return /** @type {{ id: string, publicId: string, collegeId: string }} */ (user);
  }

  /** The generic refusal for a restricted person: no reason, no source. @param {string} userId */
  async function refuseIfRestricted(userId) {
    const restricted = await safety.restrictions.restrictedAmong([userId], FEATURE);
    if (restricted.length > 0) throw new ServiceError('FEATURE_RESTRICTED');
  }

  /** @param {{ id: string, publicId: string, collegeId: string }} user */
  const crossCollegeOn = (user) =>
    flags.isEnabledOr('search.cross_college', subjectOf(user), settings.crossCollegeEnabled);

  // --- Settings ---------------------------------------------------------------------------

  /** @param {{ id: string, publicId: string, collegeId: string }} user */
  async function settingsView(user) {
    const [enabled, cross, row] = await Promise.all([
      flags.isEnabledOr('search.v1', subjectOf(user), settings.enabled),
      crossCollegeOn(user),
      read((stores) => stores.settings.find(user.id)),
    ]);
    const now = clock.now();
    const chosen = row?.discoverability ?? null;
    const snoozed = row?.promptSnoozedUntil && row.promptSnoozedUntil > now;
    return {
      enabled: Boolean(enabled && crypto.ready),
      discoverability: chosen,
      promptDue: Boolean(enabled && crypto.ready && chosen === null && !snoozed),
      crossCollegeAvailable: Boolean(cross),
    };
  }

  const getSettings = useCase('search.getSettings', async (_input, ctx) => {
    const user = await identity.getUser(/** @type {string} */ (ctx.actor?.userId));
    if (!user || user.status !== 'active') throw new ServiceError('FORBIDDEN');
    return settingsView(user);
  });

  const putSettings = useCase(
    'search.putSettings',
    /** @param {{ discoverability?: 'nobody' | 'my_college' | 'all_colleges', snoozePrompt?: true }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      const at = clock.now();
      if (input.discoverability) {
        const value = input.discoverability;
        await uow.run(async ({ stores, emit }) => {
          const before = await stores.settings.find(user.id);
          await stores.settings.choose(user.id, value, at);
          if (before?.discoverability !== value) {
            await emit(searchDiscoverabilityChanged, {
              userId: user.id,
              discoverability: value,
              changedAt: at.toISOString(),
            });
          }
        });
        metrics.count(
          'vouch_search_discoverability_changes_total',
          'People who chose who can find them.',
          { mode: value },
        );
      } else if (input.snoozePrompt) {
        await uow.run(({ stores }) =>
          stores.settings.snooze(
            user.id,
            new Date(at.getTime() + settings.promptSnoozeDays * DAY_MS),
            at,
          ),
        );
      }
      return settingsView(user);
    },
    { idempotent: true },
  );

  // --- Filters ----------------------------------------------------------------------------

  const getFilters = useCase('search.getFilters', async (_input, ctx) => {
    const user = await gate(ctx);
    await refuseIfRestricted(user.id);
    const [viewer, cross] = await Promise.all([
      read((stores) => stores.viewer(user.id)),
      crossCollegeOn(user),
    ]);
    if (!viewer) throw new ServiceError('PROFILE_INCOMPLETE');
    const colleges = await read((stores) => stores.colleges(viewer.clusterId));
    const year = clock.now().getUTCFullYear();
    return {
      colleges: colleges
        .filter((c) => cross || c.id === viewer.collegeId)
        .map((c) => ({ id: c.id, name: c.name, shortName: c.shortName ?? null })),
      years: Array.from({ length: 8 }, (_, i) => year - 1 + i),
      crossCollege: Boolean(cross),
      limits: {
        nameMinLetters: SEARCH_LIMITS.nameMinLetters,
        minOtherFilters: SEARCH_LIMITS.minOtherFilters,
        pageSize: SEARCH_LIMITS.pageSize,
        maxPages: SEARCH_LIMITS.maxPages,
      },
    };
  });

  // --- Abuse detection (ADR 0092) ---------------------------------------------------------

  /**
   * Records a flag at most once per person and kind per day. The person is told nothing.
   * Nothing about the query is in the flag.
   * @param {string} userId @param {'same_target' | 'blocked_or_passed' | 'variant_burst' | 'limit_hits'} kind
   * @param {number} count @param {number} windowHours
   */
  async function raise(userId, kind, count, windowHours) {
    const claimed = await redis.set(`search:anom:${userId}:${kind}`, '1', 'PX', DAY_MS, 'NX');
    if (claimed !== 'OK') return;
    const at = clock.now();
    await uow.run(async ({ stores, emit }) => {
      const recent = await stores.anomalies.countSince(userId, new Date(at.getTime() - 7 * DAY_MS));
      await stores.anomalies.insert({
        id: newId(),
        userId,
        kind,
        count,
        windowHours,
        recentAnomalies: recent + 1,
        at,
      });
      await emit(searchAnomaly, {
        userId,
        kind,
        count: Math.min(count, 100_000),
        windowHours,
        recentAnomalies: recent + 1,
        at: at.toISOString(),
      });
    });
    metrics.count('vouch_search_anomalies_total', 'Search abuse flags raised.', { kind });
  }

  /** @param {string} key @param {number} ttlMs */
  async function bump(key, ttlMs) {
    const out = await redis.multi().incr(key).pexpire(key, ttlMs, 'NX').exec();
    return Number(out?.[0]?.[1] ?? 0);
  }

  /**
   * After a search: the keyed record, then the four patterns. Never throws into the request.
   * @param {string} userId @param {import('../domain/query.js').SearchQuery} q
   * @param {string[]} resolvedTo @param {number} hiddenHits
   */
  async function afterSearch(userId, q, resolvedTo, hiddenHits) {
    try {
      const at = clock.now();
      await uow.run(({ stores }) =>
        stores.activity.insert({
          id: newId(),
          userId,
          at,
          shape: crypto.shape(canonicalOf(q)),
          filterCount: Math.min(8, filterCount(q)),
          hasName: q.nameKey !== null,
          resolvedTo,
        }),
      );
      for (const target of resolvedTo) {
        const n = await read((stores) =>
          stores.activity.countWithTarget(userId, target, new Date(at.getTime() - DAY_MS)),
        );
        if (n >= settings.anomalySameTarget) await raise(userId, 'same_target', n, 24);
      }
      if (hiddenHits > 0) {
        const n = await bump(`search:bp:${userId}`, DAY_MS);
        if (n >= settings.anomalyBlockerHits) await raise(userId, 'blocked_or_passed', n, 24);
      }
      const variants = await read((stores) =>
        stores.activity.distinctShapesSince(userId, new Date(at.getTime() - 10 * MINUTE_MS)),
      );
      if (variants >= settings.anomalyVariants) await raise(userId, 'variant_burst', variants, 1);
    } catch (err) {
      logger.warn({ err: { name: /** @type {any} */ (err)?.name } }, 'search bookkeeping failed');
    }
  }

  /** @param {string} userId */
  async function noteLimitHit(userId) {
    try {
      const n = await bump(`search:lim:${userId}`, DAY_MS);
      if (n >= settings.anomalyLimitHits) await raise(userId, 'limit_hits', n, 24);
    } catch (err) {
      logger.warn({ err: { name: /** @type {any} */ (err)?.name } }, 'search bookkeeping failed');
    }
  }

  // --- The search itself ------------------------------------------------------------------

  /**
   * Everything a result needs, for one query, in the order of the ranking. Used by the search
   * and, with a one-person "query", by the like.
   * @param {{ id: string, publicId: string, collegeId: string }} user
   * @param {import('../domain/query.js').SearchQuery} q
   */
  async function resolve(user, q) {
    const [viewer, cross] = await Promise.all([
      read((stores) => stores.viewer(user.id)),
      crossCollegeOn(user),
    ]);
    if (!viewer) throw new ServiceError('PROFILE_INCOMPLETE');
    const at = clock.now();
    const day = at.toISOString().slice(0, 10);
    const found = await read((stores) =>
      stores.candidates({
        viewerId: user.id,
        collegeId: viewer.collegeId,
        clusterId: viewer.clusterId,
        cross: Boolean(cross),
        today: day,
        seed: crypto.seed(user.id, day),
        limit: CANDIDATE_CAP,
        q,
      }),
    );
    // The SQL applies discoverability; the shared policy is checked again here (Phase 27,
    // ADR 0131), so the two can never drift apart unnoticed.
    const rows = found.filter((r) =>
      searchDiscoverable({
        discoverability: r.discoverability,
        sameCollege: r.collegeId === viewer.collegeId,
        crossCollege: Boolean(cross),
      }),
    );
    return {
      rows,
      day,
      ...(await eligible(
        user,
        rows.map((r) => r.userId),
      )),
    };
  }

  /**
   * The eligibility rules applied to ids (ADR 0088). Reuses discovery's `eligibleAmong`; the
   * searcher's own swipes are exempt (so "Liked" people and changed minds still appear), which
   * also exempts "they passed you", so that is checked again from the matching views.
   * @param {{ id: string }} user @param {readonly string[]} ids
   */
  async function eligible(user, ids) {
    const [rel, restricted] = await Promise.all([
      read((stores) => stores.relations(user.id, ids)),
      safety.restrictions.restrictedAmong(ids, FEATURE),
    ]);
    const exempt = new Set([...rel.swiped, ...rel.matches.keys()]);
    const passed = await discovery.eligibleAmong(user.id, ids, { seenExempt: exempt });
    const gone = new Set(restricted);
    const allowed = new Set(
      ids.filter((id) => passed.has(id) && !rel.passedMe.has(id) && !gone.has(id)),
    );
    // People who were found by the query but are hidden by a block or a pass: the abuse signal.
    const hiddenHits = ids.filter((id) => rel.blocked.has(id) || rel.passedMe.has(id)).length;
    return { rel, allowed, publicIds: passed, hiddenHits };
  }

  const searchPeople = useCase(
    'search.searchPeople',
    /** @param {any} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      await refuseIfRestricted(user.id);
      const q = parseQuery(input);
      if (!q) {
        metrics.count('vouch_search_requests_total', 'Searches by outcome.', {
          outcome: 'invalid',
        });
        throw new ServiceError('VALIDATION_FAILED', { message: QUERY_HINT });
      }
      try {
        await rateLimiter.hit([
          { key: `search:min:${user.id}`, max: settings.perMinute, windowMs: MINUTE_MS },
          { key: `search:day:${user.id}`, max: settings.perDay, windowMs: DAY_MS },
        ]);
      } catch (err) {
        metrics.count('vouch_search_requests_total', 'Searches by outcome.', {
          outcome: 'limited',
        });
        await noteLimitHit(user.id);
        throw err;
      }
      const { rows, day, rel, allowed, publicIds, hiddenHits } = await resolve(user, q);
      const kept = rows.filter((r) => allowed.has(r.userId));
      const cards = await profiles.getCardsFor(
        user.id,
        kept.map((r) => r.userId),
      );
      const byPublic = new Map(cards.map((/** @type {any} */ c) => [c.userId, c]));
      const ranked = kept
        .filter((r) => byPublic.has(publicIds.get(r.userId)))
        .map((r) => ({
          r,
          score:
            Number(r.mName) +
            Number(r.mCollege) +
            Number(r.mYear) +
            Number(r.mCourse) +
            Number(r.mAge) +
            Number(r.mInterests) +
            Number(r.mHome),
          key: crypto.order(user.id, r.userId, day),
        }))
        // Best match first; ties in a stable pseudo-random order (never alphabetical, never by
        // signup time or activity).
        .sort((a, b) => b.score - a.score || a.key - b.key);
      const start = (q.page - 1) * SEARCH_LIMITS.pageSize;
      const slice = ranked.slice(start, start + SEARCH_LIMITS.pageSize);
      const results = slice.map(({ r }) => {
        const matchId = rel.matches.get(r.userId) ?? null;
        return {
          card: firstNameOnly(byPublic.get(publicIds.get(r.userId))),
          relation: matchId ? 'matched' : rel.liked.has(r.userId) ? 'liked' : 'none',
          matchId,
          ...(r.isPublic && r.gradYear ? { gradYear: r.gradYear } : {}),
        };
      });
      // The people shown may be liked for an hour (and only they, ADR 0093).
      if (slice.length > 0) {
        const key = `search:shown:${user.id}`;
        await redis
          .multi()
          .sadd(key, ...slice.map(({ r }) => r.userId))
          .expire(key, SHOWN_TTL_S)
          .exec();
      }
      metrics.count('vouch_search_requests_total', 'Searches by outcome.', {
        outcome: results.length > 0 ? 'hit' : 'empty',
      });
      await afterSearch(
        user.id,
        q,
        ranked.length > 0 && ranked.length <= 3 ? ranked.map(({ r }) => r.userId) : [],
        hiddenHits,
      );
      return { results, hasMore: q.page === 1 && ranked.length > SEARCH_LIMITS.pageSize };
    },
  );

  // --- Like from search -------------------------------------------------------------------

  /**
   * `POST /v1/search/like/{targetId}`. Not an oracle: the same answer, status and work whoever
   * the target is. It counts only when the person was in this searcher's results within the
   * hour, is still eligible, the searcher is inside the like limits and has not liked them from
   * Search this week. Everything else is dropped silently.
   */
  const like = useCase(
    'search.like',
    /** @param {{ targetId: string }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      await refuseIfRestricted(user.id);
      await rateLimiter.hit([
        { key: `search:min:${user.id}`, max: settings.perMinute * 2, windowMs: MINUTE_MS },
      ]);
      const [target] = await identity.getUsersByPublicIds([input.targetId]);
      const targetId = target?.id ?? '00000000-0000-0000-0000-000000000000';
      const budget = await bump(`search:likes:${user.id}`, DAY_MS);
      const [shown, state] = await Promise.all([
        redis.sismember(`search:shown:${user.id}`, targetId),
        eligible(user, [targetId]),
      ]);
      const ok =
        target &&
        target.id !== user.id &&
        shown === 1 &&
        state.allowed.has(targetId) &&
        budget <= settings.likesPerDay;
      if (!ok) return LIKE_ANSWER;
      const claimed = await redis.set(
        `search:liked:${user.id}:${targetId}`,
        '1',
        'PX',
        settings.likeWeeksPerTarget * 7 * DAY_MS,
        'NX',
      );
      if (claimed !== 'OK') return LIKE_ANSWER;
      try {
        await matching.searchLike({ swiperId: user.id, targetId });
        metrics.count('vouch_search_likes_total', 'Likes from Search that counted.', {});
      } catch (err) {
        // Never let a failure here tell the caller anything the answer does not.
        logger.warn({ err: { name: /** @type {any} */ (err)?.name } }, 'search like failed');
      }
      return LIKE_ANSWER;
    },
    { idempotent: true },
  );

  // --- Staff ------------------------------------------------------------------------------

  /** @param {any} row @param {(id: string) => string} pub */
  const anomalyView = (row, pub) => ({
    id: row.id,
    userId: pub(row.userId),
    kind: row.kind,
    count: row.count,
    windowHours: row.windowHours,
    recentAnomalies: row.recentAnomalies,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
  });

  /** @param {readonly string[]} ids */
  async function publicIdOf(ids) {
    const unique = [...new Set(ids)];
    const users = unique.length > 0 ? await identity.getUsersByIds(unique) : [];
    const map = new Map(users.map((/** @type {any} */ u) => [u.id, u.publicId]));
    return (/** @type {string} */ id) => map.get(id) ?? '00000000-0000-0000-0000-000000000000';
  }

  const staff = {
    /** @param {{ status: 'open' | 'reviewed', limit: number, cursor?: string }} input */
    async listAnomalies(input) {
      const cursor = input.cursor
        ? JSON.parse(Buffer.from(input.cursor, 'base64url').toString('utf8'))
        : null;
      const rows = await read((stores) =>
        stores.anomalies.list(input.status, {
          limit: input.limit + 1,
          cursor: cursor ? { at: new Date(cursor.at), id: cursor.id } : null,
        }),
      );
      const page = rows.slice(0, input.limit);
      const pub = await publicIdOf(page.map((r) => r.userId));
      const last = page.at(-1);
      return {
        items: page.map((r) => anomalyView(r, pub)),
        nextCursor:
          rows.length > input.limit && last
            ? Buffer.from(
                JSON.stringify({ at: last.createdAt.toISOString(), id: last.id }),
              ).toString('base64url')
            : null,
      };
    },
    /** The audited detail (admin only): recent activity that is still kept, never raw filters. @param {{ id: string, staffId: string, trail: any }} input */
    async getAnomaly(input) {
      const at = clock.now();
      return uow.run(async ({ stores, emit }) => {
        const row = await stores.anomalies.get(input.id);
        if (!row) throw new ServiceError('NOT_FOUND');
        const activity = await stores.activity.recent(
          row.userId,
          new Date(at.getTime() - 7 * DAY_MS),
          200,
        );
        await stores.pii.log({
          subjectId: row.userId,
          kind: 'search.activity',
          purpose: 'search_review',
          actorType: 'staff',
          actorId: input.staffId,
          reference: input.id,
          at,
        });
        const pub = await publicIdOf([row.userId, ...activity.flatMap((a) => a.resolvedTo)]);
        await recordAudit(emit, input.trail, {
          action: 'search.anomaly_viewed',
          targetType: 'search_anomaly',
          targetId: input.id,
        });
        return {
          anomaly: anomalyView(row, pub),
          activity: activity.map((a) => ({
            at: a.at.toISOString(),
            filterCount: a.filterCount,
            hasName: a.hasName,
            resolvedTo: a.resolvedTo.map(pub),
          })),
        };
      });
    },
    /** @param {{ id: string, note: string, staffId: string, trail: any }} input */
    async reviewAnomaly(input) {
      const at = clock.now();
      const row = await uow.run(async ({ stores, emit }) => {
        const done = await stores.anomalies.review(input.id, input.staffId, input.note, at);
        if (done) {
          await recordAudit(emit, input.trail, {
            action: 'search.anomaly_reviewed',
            targetType: 'search_anomaly',
            targetId: input.id,
          });
        }
        return done;
      });
      if (!row) throw new ServiceError('NOT_FOUND');
      const pub = await publicIdOf([row.userId]);
      return anomalyView(row, pub);
    },
  };

  // --- Events, export, jobs ---------------------------------------------------------------

  /** @param {{ tx: any }} context */
  const scopeOf = (context) => storesFor(context.tx);

  const consumers = {
    /** `user.deleted.v1`: the person's choice, activity and flags are erased. @param {{ userId: string }} p @param {any} context */
    async onUserDeleted({ userId }, context) {
      const stores = scopeOf(context);
      await stores.settings.erase(userId);
      await stores.activity.erase(userId);
      await stores.anomalies.erase(userId);
      await redis.del(
        `search:shown:${userId}`,
        `search:bp:${userId}`,
        `search:lim:${userId}`,
        `search:likes:${userId}`,
      );
    },
    /** `match.created.v1` from Search counts as a match from search. @param {{ source?: string }} p */
    async onMatchCreated({ source }) {
      if (source === 'search') {
        metrics.count(
          'vouch_search_matches_total',
          'Matches that began with a like from Search.',
          {},
        );
      }
    },
    /** `feature.restricted.v1` for Search. @param {{ feature: string }} p */
    async onFeatureRestricted({ feature }) {
      if (feature === FEATURE) {
        metrics.count('vouch_search_restrictions_total', 'Search restrictions started.', {});
      }
    },
  };

  /** The DPDP export: the person's own choice, nothing about who or what they searched. @param {string} userId */
  async function exportFor(userId) {
    const row = await read((stores) => stores.settings.find(userId));
    return {
      discoverability: row?.discoverability ?? null,
      chosenAt: row?.chosenAt?.toISOString() ?? null,
    };
  }

  /** `search.purgeActivity` (daily): retention, in bounded batches. */
  async function purgeActivity() {
    const at = clock.now();
    const cutoff = new Date(at.getTime() - settings.logRetentionDays * DAY_MS);
    let activity = 0;
    for (let i = 0; i < 50; i += 1) {
      const n = await uow.run(({ stores }) => stores.activity.purgeBefore(cutoff, 5000));
      activity += n;
      if (n < 5000) break;
    }
    const anomalies = await uow.run(({ stores }) =>
      stores.anomalies.purgeReviewedBefore(new Date(at.getTime() - 90 * DAY_MS), 5000),
    );
    return { activity, anomalies };
  }

  /** `search.tick` (every 10 minutes): the queue gauge and the people-by-choice gauge. */
  async function tick() {
    const [open, modes] = await Promise.all([
      read((stores) => stores.anomalies.openCount()),
      read((stores) => stores.settings.counts()),
    ]);
    metrics.setGauge(
      'vouch_search_anomaly_queue',
      'Open Search anomalies waiting for review.',
      {},
      open,
    );
    for (const { mode, n } of modes) {
      metrics.setGauge(
        'vouch_search_people',
        'People by who can find them (unchosen = not yet chosen).',
        { mode },
        n,
      );
    }
    return { open };
  }

  return {
    getSettings,
    putSettings,
    getFilters,
    searchPeople,
    like,
    staff,
    consumers,
    exportFor,
    purgeActivity,
    tick,
  };
}
