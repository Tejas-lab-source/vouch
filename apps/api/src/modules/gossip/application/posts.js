// @ts-check
import {
  gossipPostBlocked,
  gossipPostHeld,
  gossipPostHidden,
  gossipPostLive,
  gossipThreatBlocked,
  ServiceError,
} from '@vouch/contracts';
import { decodeCursor, encodeCursor } from '../domain/cursor.js';
import { authorStatusOf, noticeOf } from '../domain/notice.js';
import { ModerationFailure, decideFromModel } from '../domain/model-result.js';
import { makeLayer1 } from './layer1.js';
import { makeSupport } from './support.js';

const DAY_MS = 86_400_000;
/** @typedef {'laugh' | 'fire' | 'wow' | 'coffee' | 'eyes'} Reaction */

/** @param {string} s */
const chars = (s) => [...s].length;

/**
 * Gossip: posting, the moderation job, reading, reactions, reports and the poster's own list
 * (ADRs 0072 to 0078). A post is created `pending` and goes live only through `publish`, after
 * the identity filter, the blocklist and the text-moderation provider all passed (or through a
 * moderator, in `staff.js`). Anything that cannot be checked is held (fail closed).
 *
 * Logging rule: nothing in this file logs a post's text, an author id or a provider response.
 * @param {import('../ports.js').GossipDeps} deps
 */
export function makeGossip(deps) {
  const { useCase, uow, read, identity, safety, flags, clock, newId, settings } = deps;
  const { metrics, rateLimiter, jobs, moderation } = deps;
  const layer1 = makeLayer1(deps);
  const { supportFor } = makeSupport(settings);

  const zeroCounts = () => ({ laugh: 0, fire: 0, wow: 0, coffee: 0, eyes: 0 });

  /**
   * The signed-in, active, verified user with Gossip on for them.
   * @param {any} ctx
   */
  async function gate(ctx) {
    const userId = /** @type {string} */ (ctx.actor?.userId);
    const user = await identity.getUser(userId);
    if (!user || user.status !== 'active') throw new ServiceError('FORBIDDEN');
    const on = await flags.isEnabledOr(
      'gossip.v1',
      { userId: user.id, publicId: user.publicId, collegeId: user.collegeId },
      settings.enabled,
    );
    if (!on) throw new ServiceError('FEATURE_DISABLED');
    if (await safety.isBanned(user.id)) throw new ServiceError('FORBIDDEN');
    return /** @type {{ id: string, collegeId: string, campusId?: string | null, createdAt: Date }} */ (
      user
    );
  }

  /**
   * Phase 24 (owner decision D6): only an active profile posts or reacts; everyone signed in
   * may read. Fails closed: a failed read refuses.
   * @param {string} userId
   */
  async function requireActiveProfile(userId) {
    const active = await read((/** @type {any} */ stores) =>
      stores.colleges.profileActive(userId),
    ).catch(() => false);
    if (!active) throw new ServiceError('PROFILE_INCOMPLETE');
  }

  /** A restricted user gets only the generic FEATURE_RESTRICTED. @param {string} userId */
  async function refuseIfRestricted(userId) {
    if ((await safety.restrictions.restrictedAmong([userId], 'gossip')).length > 0)
      throw new ServiceError('FEATURE_RESTRICTED');
  }

  /** @param {string} userId */
  const consentGiven = (userId) => identity.gossipConsentOf(userId);

  /**
   * Counts per reaction for the posts, as `Map<postId, counts>`.
   * @param {any} stores @param {readonly string[]} ids
   */
  async function countsOf(stores, ids) {
    /** @type {Map<string, ReturnType<typeof zeroCounts>>} */
    const map = new Map(ids.map((id) => [id, zeroCounts()]));
    for (const row of await stores.reactions.counts(ids)) {
      const counts = /** @type {any} */ (map.get(row.postId));
      if (counts && row.reaction in counts) counts[row.reaction] = row.n;
    }
    return map;
  }

  /** A post as readers see it: no author, ever (ADR 0072). @param {any} row @param {any} counts @param {string | null} mine @param {string} viewerId */
  const readerView = (row, counts, mine, viewerId) => ({
    id: row.id,
    nickname: row.nickname,
    body: row.body,
    postedAt: new Date(row.liveAt).toISOString(),
    reactions: counts,
    myReaction: mine,
    mine: row.authorId === viewerId,
  });

  /** A post as its author sees it. @param {any} row @param {any} counts @param {Date} now */
  function authorView(row, counts, now) {
    const facts = {
      status: row.status,
      category: row.category ?? null,
      detail: row.detail ?? null,
      hidden: Boolean(row.hidden),
      expiresAt: row.expiresAt ?? null,
    };
    return {
      id: row.id,
      nickname: row.nickname,
      body: row.body,
      status: authorStatusOf(facts, now),
      notice: noticeOf(facts),
      createdAt: new Date(row.createdAt).toISOString(),
      expiresAt: row.expiresAt ? new Date(row.expiresAt).toISOString() : null,
      reactions: counts,
    };
  }

  /** @param {{ kind: string }} notice */
  const supportOf = (notice) =>
    notice.kind === 'support_self_harm'
      ? supportFor('self_harm')
      : notice.kind === 'support_sexual_violence'
        ? supportFor('sexual_violence')
        : null;

  /** Drops rows by authors the viewer blocked (either direction). @param {any[]} rows @param {string} viewerId */
  async function withoutBlocked(rows, viewerId) {
    if (rows.length === 0) return rows;
    const hidden = new Set(
      await safety.blockPolicy.blockedAmong(viewerId, [
        ...new Set(rows.map((r) => /** @type {string} */ (r.authorId))),
      ]),
    );
    return rows.filter((r) => !hidden.has(r.authorId));
  }

  /** Readers: shed per person, then the work. @param {string} userId @param {number} max */
  const limitReads = (userId, max) =>
    rateLimiter.hit([{ key: `gossip:read:${userId}`, max, windowMs: 60_000 }]);

  // --- reading ------------------------------------------------------------------------------

  const listGossip = useCase(
    'gossip.list',
    /** @param {{ cursor?: string, limit: number, campus?: 'mine' }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      await refuseIfRestricted(user.id);
      await limitReads(user.id, settings.readPerMinute);
      const cursor = decodeCursor(input.cursor);
      const now = clock.now();
      const items = await read(async (stores) => {
        const rows = await withoutBlocked(
          await stores.posts.feed({
            collegeId: user.collegeId,
            // Phase 26: the College Hub's campus view (no campus yet: the whole college).
            campusId: input.campus === 'mine' ? (user.campusId ?? null) : null,
            viewerId: user.id,
            now,
            cursorAt: cursor?.at ?? null,
            cursorId: cursor?.id ?? null,
            limit: input.limit + 1,
          }),
          user.id,
        );
        const ids = rows.map((r) => r.id);
        const [counts, mine] = await Promise.all([
          countsOf(stores, ids),
          stores.reactions.mine(user.id, ids),
        ]);
        const myBy = new Map(mine.map((m) => [m.postId, m.reaction]));
        return rows.map((r) => ({
          row: r,
          view: readerView(r, counts.get(r.id), myBy.get(r.id) ?? null, user.id),
        }));
      });
      const pageItems = items.slice(0, input.limit);
      const last = pageItems.at(-1);
      metrics.count('vouch_gossip_reads_total', 'Gossip lists served.', {}, 1);
      return {
        items: pageItems.map((i) => i.view),
        nextCursor:
          items.length > input.limit && last
            ? encodeCursor({ at: last.row.liveAt, id: last.row.id })
            : null,
      };
    },
  );

  const listMine = useCase(
    'gossip.listMine',
    /** @param {{ cursor?: string, limit: number }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      const cursor = decodeCursor(input.cursor);
      const now = clock.now();
      return read(async (stores) => {
        const rows = await stores.posts.mine(
          user.id,
          cursor?.at ?? null,
          cursor?.id ?? null,
          input.limit + 1,
        );
        const shown = rows.slice(0, input.limit);
        const counts = await countsOf(
          stores,
          shown.map((r) => r.id),
        );
        const last = shown.at(-1);
        return {
          items: shown.map((r) => authorView(r, counts.get(r.id), now)),
          nextCursor:
            rows.length > input.limit && last
              ? encodeCursor({ at: last.createdAt, id: last.id })
              : null,
        };
      });
    },
  );

  const nicknames = useCase('gossip.nicknames', async (_input, ctx) => {
    const user = await gate(ctx);
    return { items: await read((stores) => stores.nicknames.forCollege(user.collegeId)) };
  });

  const precheck = useCase(
    'gossip.precheck',
    /** @param {{ body: string }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      await refuseIfRestricted(user.id);
      await rateLimiter.hit([
        { key: `gossip:precheck:${user.id}`, max: settings.precheckPerMinute, windowMs: 60_000 },
      ]);
      try {
        const issues = await layer1.identityIssues(user.collegeId, input.body);
        return {
          issues: issues.map((i) => ({ rule: i.rule, hold: i.severity === 'hold' })),
        };
      } catch {
        // Hints are best effort; posting always checks again and fails closed.
        return { issues: [] };
      }
    },
  );

  const getSupport = useCase('gossip.support', async (_input, ctx) => {
    await gate(ctx);
    return { selfHarm: supportFor('self_harm'), sexualViolence: supportFor('sexual_violence') };
  });

  // --- settings -----------------------------------------------------------------------------

  /** @param {string} userId */
  async function settingsView(userId) {
    const [row, consent] = await Promise.all([
      read((stores) => stores.settings.find(userId)),
      consentGiven(userId),
    ]);
    return {
      hideFromFeed: row?.hideFromFeed ?? false,
      consent: Boolean(consent),
      consentVersion: settings.consentVersion,
      minChars: settings.minChars,
      maxChars: settings.maxChars,
      postsPerDay: settings.postsPerDay,
      cooldownMinutes: settings.cooldownMinutes,
      postTtlHours: settings.postTtlHours,
    };
  }

  const getSettings = useCase('gossip.getSettings', async (_input, ctx) => {
    const user = await gate(ctx);
    return settingsView(user.id);
  });

  const putSettings = useCase(
    'gossip.putSettings',
    /** @param {{ hideFromFeed: boolean }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      await uow.run(({ stores }) =>
        stores.settings.setHide(user.id, input.hideFromFeed, clock.now()),
      );
      return settingsView(user.id);
    },
  );

  // --- posting ------------------------------------------------------------------------------

  /**
   * What Layers 1 and 1b say about a new post: where it starts.
   * @param {Awaited<ReturnType<typeof layer1.check>>} result @param {Date} now
   */
  function startOf(result, now) {
    /** @type {any} */
    const base = { layer1Ok: false, layer1bOk: false, checkedVersion: null, createdAt: now };
    if (result.unavailable) {
      // Names or blocklist could not be loaded: a person decides (fail closed).
      return { ...base, status: 'held', category: 'held', detail: 'unavailable' };
    }
    const common = { ...base, checkedVersion: result.version };
    const { hit, identity: issues } = result;
    if (hit?.severity === 'block') {
      const threat = hit.category === 'threat';
      return {
        ...common,
        status: 'blocked',
        category: hit.category,
        detail: 'blocklist',
        urgent: threat,
        legalHold: threat,
        decidedAt: now,
        layer1Ok: true,
        layer1bOk: false,
      };
    }
    const idBlock = issues.find((i) => i.severity === 'block');
    if (idBlock) {
      return {
        ...common,
        status: 'blocked',
        category: 'identity',
        detail: idBlock.rule,
        decidedAt: now,
        layer1Ok: false,
        layer1bOk: true,
      };
    }
    const idHold = issues.find((i) => i.severity === 'hold');
    if (hit?.severity === 'hold' || idHold) {
      return {
        ...common,
        status: 'held',
        category: hit ? hit.category : 'identity',
        detail: hit ? 'blocklist' : /** @type {any} */ (idHold).rule,
        layer1Ok: !idHold,
        layer1bOk: !hit,
      };
    }
    return { ...common, status: 'pending', layer1Ok: true, layer1bOk: true };
  }

  const createPost = useCase(
    'gossip.createPost',
    /** @param {{ postId: string, nickname: string, body: string }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      await refuseIfRestricted(user.id);
      await requireActiveProfile(user.id);
      if (!(await consentGiven(user.id))) throw new ServiceError('CONSENT_REQUIRED');
      const now = clock.now();
      const minAge = settings.minAccountAgeDays * DAY_MS;
      if (now.getTime() - new Date(user.createdAt).getTime() < minAge)
        throw new ServiceError('GOSSIP_ACCOUNT_TOO_NEW');
      await rateLimiter.hit([
        { key: `gossip:post:${user.id}`, max: settings.postPerMinute, windowMs: 60_000 },
      ]);
      const body = input.body.trim();
      const length = chars(body);
      if (length < settings.minChars || length > settings.maxChars) {
        throw new ServiceError('VALIDATION_FAILED', {
          message: `Posts are ${settings.minChars} to ${settings.maxChars} characters.`,
        });
      }
      // eslint-disable-next-line no-control-regex
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body)) {
        throw new ServiceError('VALIDATION_FAILED', { message: 'That text cannot be posted.' });
      }

      // Layer 1 and 1b run before the transaction (they read, never write, apart from seeding).
      const checked = await layer1.check(user.collegeId, body);
      const start = startOf(checked, now);

      const outcome = await uow.run(async ({ stores, emit }) => {
        await stores.posts.lockAuthor(user.id);
        const existing = await stores.posts.find(input.postId);
        if (existing) {
          if (existing.authorId !== user.id) throw new ServiceError('CONFLICT');
          return { row: existing, replay: true };
        }
        if (!(await stores.nicknames.allowedAt(input.nickname, user.collegeId))) {
          throw new ServiceError('VALIDATION_FAILED', { message: 'Pick one of the nicknames.' });
        }
        const day = await stores.posts.activitySince(user.id, new Date(now.getTime() - DAY_MS));
        if (day.n >= settings.postsPerDay) throw new ServiceError('GOSSIP_DAILY_LIMIT');
        if (
          day.last &&
          now.getTime() - new Date(day.last).getTime() < settings.cooldownMinutes * 60_000
        )
          throw new ServiceError('GOSSIP_COOLDOWN');

        const blocked = start.status === 'blocked';
        const row = {
          id: input.postId,
          collegeId: user.collegeId,
          campusId: user.campusId ?? null,
          authorId: user.id,
          nickname: input.nickname,
          body,
          urgent: false,
          legalHold: false,
          decidedAt: null,
          // Blocked posts keep their text for review, then are deleted (ADR 0076); threats are
          // held for the law instead (no purge date).
          purgeAfter:
            blocked && !start.legalHold
              ? new Date(now.getTime() + settings.blockedRetentionDays * DAY_MS)
              : null,
          ...start,
        };
        await stores.posts.insert(row);
        const at = now.toISOString();
        if (row.status === 'blocked') {
          await emit(gossipPostBlocked, { postId: row.id, category: row.category ?? 'held', at });
          if (row.category === 'threat') await emit(gossipThreatBlocked, { postId: row.id, at });
        } else if (row.status === 'held') {
          await emit(gossipPostHeld, { postId: row.id, category: row.category ?? 'held', at });
        }
        return { row: { ...row, expiresAt: null, hidden: false }, replay: false };
      });

      const row = outcome.row;
      if (!outcome.replay) {
        metrics.count(
          'vouch_gossip_posts_total',
          'Gossip posts submitted, by first outcome.',
          { outcome: row.status, category: row.category ?? 'none' },
          1,
        );
        if (row.status === 'pending') {
          // Layer 2 runs in a job. If it cannot be queued, the stale-pending sweep holds the post.
          await jobs
            .add('gossip.moderate', { postId: row.id }, { attempts: settings.moderationAttempts })
            .catch(() => {
              metrics.count('vouch_gossip_enqueue_failures_total', 'Layer 2 not queued.', {}, 1);
            });
        } else if (row.status === 'blocked') {
          await afterBlock(user.id, row.category);
        }
      }
      const view = authorView(row, zeroCounts(), now);
      return { post: view, support: supportOf(view.notice) };
    },
  );

  /**
   * Repeat blocks restrict the person from Gossip (ADR 0075). Identity and the two support
   * categories do not count.
   * @param {string} authorId @param {string | null | undefined} category
   */
  async function afterBlock(authorId, category) {
    if (!category || ['identity', 'self_harm', 'sexual_violence'].includes(category)) return;
    const since = new Date(clock.now().getTime() - DAY_MS);
    const n = await read((stores) => stores.posts.blockedSince(authorId, since));
    if (n < settings.autorestrictBlocked) return;
    await safety.restrictions.autoRestrict({
      userId: authorId,
      feature: 'gossip',
      trigger: 'blocked_posts',
      reason: 'Several Gossip posts were not published.',
    });
    metrics.count('vouch_gossip_autorestrictions_total', 'Automatic Gossip restrictions.', {}, 1);
  }

  const deletePost = useCase(
    'gossip.deletePost',
    /** @param {{ id: string }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      const now = clock.now();
      await uow.run(async ({ stores }) => {
        const row = await stores.posts.findForUpdate(input.id);
        if (!row || row.authorId !== user.id || ['deleted', 'removed'].includes(row.status))
          throw new ServiceError('NOT_FOUND');
        await stores.posts.markDeleted(
          input.id,
          now,
          new Date(now.getTime() + settings.purgeDays * DAY_MS),
          new Date(now.getTime() + settings.legalRetentionDays * DAY_MS),
        );
      });
      return { deleted: /** @type {const} */ (true) };
    },
  );

  // --- Layer 2 (the job) --------------------------------------------------------------------

  /** Holds a pending post (fail closed). @param {any} row @param {string} detail */
  async function holdPending(row, detail) {
    const at = clock.now();
    await uow.run(async ({ stores, emit }) => {
      await stores.posts.setOutcome(row.id, {
        status: 'held',
        category: 'held',
        detail,
        urgent: false,
        layer1Ok: row.layer1Ok,
        layer1bOk: row.layer1bOk,
        layer2Ok: false,
        checkedVersion: row.checkedVersion,
        at,
        purgeAfter: null,
      });
      await emit(gossipPostHeld, { postId: row.id, category: 'held', at: at.toISOString() });
    });
    metrics.count(
      'vouch_gossip_moderation_total',
      'Layer 2 outcomes.',
      { outcome: 'held', reason: detail },
      1,
    );
  }

  /**
   * Layer 2 for one post. Throws (so the queue retries) only for retryable provider errors
   * before the last attempt; after that, or for any other failure, the post is held.
   * @param {{ postId: string }} payload @param {{ attemptsMade?: number, opts?: { attempts?: number } }} [job]
   */
  async function moderate(payload, job = {}) {
    const row = await read((stores) => stores.posts.find(payload.postId));
    if (!row || row.status !== 'pending') return;
    const attempts = job.opts?.attempts ?? settings.moderationAttempts;
    const last = (job.attemptsMade ?? 0) + 1 >= attempts;

    try {
      // A daily quota so a flood cannot run up the provider bill: past it, posts are held.
      await rateLimiter.hit([
        { key: 'gossip:moderation:daily', max: settings.moderationDailyQuota, windowMs: DAY_MS },
      ]);
    } catch {
      metrics.count(
        'vouch_gossip_moderation_errors_total',
        'Layer 2 errors.',
        { kind: 'quota' },
        1,
      );
      await holdPending(row, 'quota');
      return;
    }

    const started = Date.now();
    /** @type {import('../domain/model-result.js').ModelResult} */
    let result;
    try {
      result = await moderation.classify(row.body);
    } catch (error) {
      const kind = error instanceof ModerationFailure ? error.kind : 'error';
      metrics.count('vouch_gossip_moderation_errors_total', 'Layer 2 errors.', { kind }, 1);
      if (!last && ['error', 'timeout', 'rate_limited'].includes(kind)) {
        // The thrown error carries a fixed kind only: no text, URL or response.
        throw new ModerationFailure(/** @type {any} */ (kind));
      }
      await holdPending(row, kind);
      return;
    }
    metrics.observe(
      'vouch_gossip_moderation_seconds',
      'Layer 2 call time.',
      {},
      (Date.now() - started) / 1000,
    );

    const decision = decideFromModel(result, {
      blockScore: settings.blockScore,
      holdScore: settings.holdScore,
      thresholds: settings.thresholds,
    });
    if (decision.outcome === 'hold') {
      await holdPending(row, decision.category ?? 'held');
      return;
    }
    if (decision.outcome === 'block') {
      await blockPending(row, decision);
      return;
    }
    await publish(row);
  }

  /** @param {any} row @param {{ category: string | null, urgent: boolean }} decision */
  async function blockPending(row, decision) {
    const at = clock.now();
    const legal = decision.urgent || decision.category === 'threat';
    await uow.run(async ({ stores, emit }) => {
      await stores.posts.setOutcome(row.id, {
        status: 'blocked',
        category: decision.category,
        detail: 'model',
        urgent: legal,
        layer1Ok: row.layer1Ok,
        layer1bOk: row.layer1bOk,
        layer2Ok: false,
        checkedVersion: row.checkedVersion,
        legalHold: legal,
        at,
        purgeAfter: legal ? null : new Date(at.getTime() + settings.blockedRetentionDays * DAY_MS),
      });
      await emit(gossipPostBlocked, {
        postId: row.id,
        category: decision.category ?? 'held',
        at: at.toISOString(),
      });
      if (legal) await emit(gossipThreatBlocked, { postId: row.id, at: at.toISOString() });
    });
    metrics.count(
      'vouch_gossip_moderation_total',
      'Layer 2 outcomes.',
      { outcome: 'blocked', reason: decision.category ?? 'none' },
      1,
    );
    const authorId = await read((stores) => stores.posts.authorOf(row.id));
    if (authorId) await afterBlock(authorId, decision.category);
  }

  /**
   * The only path from `pending` to `live` without a moderator. Re-checks what could have
   * changed while Layer 2 ran: the blocklist version, and whether the author is now banned or
   * restricted. Anything doubtful is held.
   * @param {any} row
   */
  async function publish(row) {
    const authorId = await read((stores) => stores.posts.authorOf(row.id));
    if (!authorId) return;
    if (
      (await safety.isBanned(authorId)) ||
      (await safety.restrictions.restrictedAmong([authorId], 'gossip')).length > 0
    ) {
      await holdPending(row, 'author');
      return;
    }
    let version = row.checkedVersion;
    const current = await read((stores) => stores.blocklist.version());
    if (current !== version) {
      const again = await layer1.check(row.collegeId, row.body);
      if (again.unavailable || again.hit || again.identity.length > 0) {
        await holdPending(row, again.unavailable ? 'unavailable' : 'rescan');
        return;
      }
      version = again.version;
    }
    const at = clock.now();
    const live = await uow.run(async ({ stores, emit }) => {
      const ok = await stores.posts.makeLive(row.id, {
        at,
        expiresAt: new Date(at.getTime() + settings.postTtlHours * 3_600_000),
        approvedBy: null,
        layer2Ok: true,
        version,
        from: ['pending'],
      });
      if (ok)
        await emit(gossipPostLive, {
          postId: row.id,
          collegeId: row.collegeId,
          at: at.toISOString(),
        });
      return ok;
    });
    if (live)
      metrics.count(
        'vouch_gossip_moderation_total',
        'Layer 2 outcomes.',
        { outcome: 'live', reason: 'none' },
        1,
      );
  }

  // --- reactions and reports ----------------------------------------------------------------

  /**
   * A live post the viewer may see, or NOT_FOUND (also for blocked authors).
   * @param {string} id @param {{ id: string, collegeId: string }} user
   */
  async function visiblePost(id, user) {
    const row = await read((stores) => stores.posts.findLive(id, user.collegeId, clock.now()));
    if (!row) throw new ServiceError('NOT_FOUND');
    if (row.authorId !== user.id && (await safety.blockPolicy.isBlocked(user.id, row.authorId)))
      throw new ServiceError('NOT_FOUND');
    return row;
  }

  /** @param {any} row @param {string} viewerId */
  async function readerViewOf(row, viewerId) {
    return read(async (stores) => {
      const [counts, mine] = await Promise.all([
        countsOf(stores, [row.id]),
        stores.reactions.mine(viewerId, [row.id]),
      ]);
      return readerView(row, counts.get(row.id), mine[0]?.reaction ?? null, viewerId);
    });
  }

  const putReaction = useCase(
    'gossip.putReaction',
    /** @param {{ id: string, reaction: Reaction }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      await refuseIfRestricted(user.id);
      await requireActiveProfile(user.id);
      await rateLimiter.hit([
        { key: `gossip:react:${user.id}`, max: settings.reactPerMinute, windowMs: 60_000 },
      ]);
      const row = await visiblePost(input.id, user);
      await uow.run(({ stores }) =>
        stores.reactions.put(row.id, user.id, input.reaction, clock.now()),
      );
      metrics.count('vouch_gossip_reactions_total', 'Gossip reactions.', {}, 1);
      return readerViewOf(row, user.id);
    },
  );

  const deleteReaction = useCase(
    'gossip.deleteReaction',
    /** @param {{ id: string }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      const row = await visiblePost(input.id, user);
      await uow.run(({ stores }) => stores.reactions.remove(row.id, user.id));
      return readerViewOf(row, user.id);
    },
  );

  const reportPost = useCase(
    'gossip.report',
    /** @param {{ id: string, reason: string }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      await refuseIfRestricted(user.id);
      await rateLimiter.hit([
        { key: `gossip:report:${user.id}`, max: settings.reportsPerHour, windowMs: 3_600_000 },
      ]);
      const row = await visiblePost(input.id, user);
      // The answer is always the same, so nobody can tell whether it counted.
      if (row.authorId === user.id) return { reported: /** @type {const} */ (true) };
      const weights = await safety.reporterWeights([user.id]);
      const weight = weights.get(user.id) ?? 0;
      const at = clock.now();
      await uow.run(async ({ stores, emit }) => {
        const post = await stores.posts.findForUpdate(row.id);
        if (!post || post.status !== 'live') return;
        const inserted = await stores.reports.insert({
          id: newId(),
          postId: row.id,
          reporterId: user.id,
          reason: input.reason,
          weight,
          at,
        });
        if (!inserted) return;
        const since = post.reviewedAt ?? null;
        const total = await stores.reports.weightSince(row.id, since);
        if (total.total >= settings.reportsHideWeight && !post.hidden) {
          if (await stores.posts.hide(row.id, 'reports')) {
            await emit(gossipPostHidden, {
              postId: row.id,
              reason: 'reports',
              at: at.toISOString(),
            });
            metrics.count('vouch_gossip_autohides_total', 'Posts hidden by reports.', {}, 1);
          }
        }
      });
      metrics.count('vouch_gossip_reports_total', 'Gossip reports.', { reason: input.reason }, 1);
      return { reported: /** @type {const} */ (true) };
    },
  );

  /**
   * Phase 23 (ADR 0109): the same text checks for other modules (event titles, descriptions and
   * ratings). The blocklist, then the model. FAIL CLOSED: anything but a clean answer is `hold`
   * (a person decides), and an unreachable list or provider is `hold` too. The text is never
   * stored or logged here.
   * @param {string} collegeId @param {string} text
   * @returns {Promise<'pass' | 'hold' | 'block'>}
   */
  async function moderateText(collegeId, text) {
    const checked = await layer1.check(collegeId, text);
    if (checked.unavailable) return 'hold';
    if (checked.hit) return checked.hit.severity === 'block' ? 'block' : 'hold';
    try {
      const result = await moderation.classify(text);
      return decideFromModel(result, {
        blockScore: settings.blockScore,
        holdScore: settings.holdScore,
        thresholds: settings.thresholds,
      }).outcome;
    } catch {
      return 'hold';
    }
  }

  return {
    gate,
    layer1,
    moderateText,
    listGossip,
    listMine,
    nicknames,
    precheck,
    getSupport,
    getSettings,
    putSettings,
    createPost,
    deletePost,
    moderate,
    putReaction,
    deleteReaction,
    reportPost,
    holdPending,
    publish,
    afterBlock,
    countsOf,
    zeroCounts,
    supportFor,
  };
}
