// @ts-check
import { ServiceError } from '@vouch/contracts';
import {
  decodeFeedCursor,
  encodeFeedCursor,
  categoryInput,
  eventEnded,
  followEligibility,
  legacyCategoryOf,
} from '../domain/rules.js';

const HOUR_MS = 3600 * 1000;

/** @param {{ at: Date, id: string } | null} after */
const cursorOf = (after) =>
  after ? Buffer.from(`${after.at.toISOString()}|${after.id}`).toString('base64url') : null;

/** @param {string | undefined} cursor @returns {{ at: Date, id: string } | null} */
const decode = (cursor) => {
  if (!cursor) return null;
  const [iso, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const at = new Date(iso ?? '');
  if (Number.isNaN(at.getTime()) || !/^[0-9a-f-]{36}$/.test(id ?? '')) return null;
  return { at, id: /** @type {string} */ (id) };
};

/**
 * The feed (Phase 15B, ADR 0045): pinned posts, then upcoming events (soonest first), then
 * updates (newest first), for one viewer. Club pages, "Interested" and "Hide this club".
 *
 * Each response is cached per viewer for FEED_CACHE_SECONDS. The cache key carries a per-viewer
 * version that the viewer's own changes (interest, hide) bump, so they see them at once; other
 * people's posts appear within the cache time.
 * @param {any} deps
 * @param {ReturnType<typeof import('./common.js').makeCommon>} common
 * @param {ReturnType<typeof import('./posts.js').makePosts>} posts
 */
export function makeFeed(deps, common, posts) {
  const { uow, read, redis, clock, rateLimiter, settings, logger } = deps;
  const useCase = /** @type {import('../../../platform/use-case.js').UseCaseFactory} */ (
    deps.useCase
  );
  const {
    viewer,
    collegesOf,
    clubSummary,
    visible,
    readable,
    requireActiveProfile,
    clubsOn,
    eligibility,
  } = common;
  const { context, clubPost } = posts.views;

  // --- the per-viewer cache -------------------------------------------------------------------

  /** @param {string} userId */
  const versionKey = (userId) => `clubs:feed:v:${userId}`;

  /** @param {string} userId */
  async function versionOf(userId) {
    if (!redis || settings.feedCacheSeconds <= 0) return null;
    try {
      return (await redis.get(versionKey(userId))) ?? '0';
    } catch {
      return null;
    }
  }

  /** @param {string} userId */
  async function bump(userId) {
    if (!redis) return;
    try {
      // Phase 27: one MULTI, so a crash between the two can never leave the key without a TTL.
      await redis.multi().incr(versionKey(userId)).expire(versionKey(userId), 86_400).exec();
    } catch (err) {
      logger.warn({ err }, 'feed cache version not bumped');
    }
  }

  /**
   * @template T
   * @param {string} userId @param {string} key @param {() => Promise<T>} load
   * @returns {Promise<T>}
   */
  async function cached(userId, key, load) {
    const version = await versionOf(userId);
    if (version === null) return load();
    const full = `clubs:feed:${userId}:${version}:${key}`;
    try {
      const hit = await redis.get(full);
      if (hit) return JSON.parse(hit);
    } catch {
      return load();
    }
    const value = await load();
    redis.set(full, JSON.stringify(value), 'EX', settings.feedCacheSeconds).catch(() => {});
    return value;
  }

  // --- views ----------------------------------------------------------------------------------

  /**
   * Feed posts with my interest marks, likes and pins. With `v2`, also my saves and whether I
   * follow the club (Phase 25). Never who else liked, saved or followed.
   * @param {readonly any[]} rows @param {{ id: string, clubsV1: boolean }} me
   * @param {Set<string>} [pinnedIds] @param {{ v2?: boolean }} [options]
   */
  async function feedPosts(rows, me, pinnedIds, options = {}) {
    if (rows.length === 0) return [];
    const userId = me.id;
    const ids = rows.map((p) => p.id);
    const now = clock.now();
    const [c, mine, liked, pins, saved, follows] = await read(async (/** @type {any} */ stores) => [
      await context(rows, stores, me),
      await stores.interests.mine(userId, ids),
      await stores.likes.mine(userId, ids),
      pinnedIds ? null : await stores.feed.pinnedOf(ids),
      options.v2 ? await stores.saves.mine(userId, ids) : [],
      options.v2 ? await stores.follows.clubIdsOf(userId) : [],
    ]);
    const interested = new Set(mine.map((/** @type {any} */ r) => r.postId));
    const likedIds = new Set(liked.map((/** @type {any} */ r) => r.postId));
    const savedIds = new Set(saved.map((/** @type {any} */ r) => r.postId));
    const followed = new Set(follows);
    const pinned = pinnedIds ?? new Set(pins.map((/** @type {any} */ r) => r.postId));
    return rows.map((p) => ({
      ...clubPost(p, c),
      interested: interested.has(p.id),
      pinned: pinned.has(p.id),
      ended: eventEnded(p, now),
      likeCount: Number(p.likeCount ?? 0),
      liked: likedIds.has(p.id),
      ...(options.v2 ? { saved: savedIds.has(p.id), following: followed.has(p.clubId) } : {}),
    }));
  }

  // --- the feed -------------------------------------------------------------------------------

  const getFeed = useCase(
    'clubs.getFeed',
    /** @param {{ cursor?: string, limit: number, kind?: 'event' | 'update', category?: string, scope: 'all' | 'college' }} input */
    async (input, ctx) => {
      const me = await viewer(ctx);
      const key = JSON.stringify([
        input.cursor ?? '',
        input.limit,
        input.kind ?? '',
        input.category ?? '',
        input.scope,
        me.clubsV1,
      ]);
      // Phase 26: a 15B category maps to the current one; with clubs.v1 off it also has to be
      // the club's 15B category, so the filter gives exactly what it gave before.
      const wanted = input.category ? categoryInput(input.category).category : null;
      const legacy = input.category && !me.clubsV1 ? input.category : null;
      const clubPage = await cached(me.id, key, async () => {
        const now = clock.now();
        const cursor = decodeFeedCursor(input.cursor);
        if (input.cursor && !cursor) throw new ServiceError('VALIDATION_FAILED');
        const base = {
          collegeId: me.collegeId,
          userId: me.id,
          category: wanted,
          legacyCategory: legacy,
          collegeOnly: input.scope === 'college',
        };
        // Pins show on the first page only, and nowhere else in the feed.
        const pinnedRows = await read((/** @type {any} */ stores) =>
          stores.feed.pinned({
            collegeId: me.collegeId,
            userId: me.id,
            perScope: settings.maxPins,
          }),
        );
        const shownPins = pinnedRows.filter(
          (/** @type {any} */ p) =>
            (!input.kind || p.kind === input.kind) &&
            (!wanted || p.category === wanted) &&
            (!legacy ||
              legacyCategoryOf({
                category: p.clubCategory,
                legacyCategory: p.clubLegacyCategory,
              }) === legacy) &&
            (input.scope === 'all' || p.collegeId === me.collegeId || !p.collegeId) &&
            !eventEnded(p, now),
        );
        const exclude = pinnedRows.map((/** @type {any} */ p) => p.id);
        /** @type {any[]} */
        const rows = [];
        /** @type {import('../domain/rules.js').FeedCursor | null} */
        let next = null;
        const wantEvents = input.kind !== 'update';
        const wantUpdates = input.kind !== 'event';
        if (wantEvents && (!cursor || cursor.section === 'events')) {
          const events = await read((/** @type {any} */ stores) =>
            stores.feed.events({
              ...base,
              now,
              exclude,
              after: cursor ? { at: new Date(cursor.at), id: cursor.id } : null,
              limit: input.limit + 1,
            }),
          );
          rows.push(...events.slice(0, input.limit));
          const last = rows.at(-1);
          if (events.length > input.limit && last) {
            next = { section: 'events', at: last.startsAt.toISOString(), id: last.id };
          }
        }
        if (!next && wantUpdates && rows.length < input.limit) {
          const after =
            cursor?.section === 'updates' ? { at: new Date(cursor.at), id: cursor.id } : null;
          const room = input.limit - rows.length;
          const updates = await read((/** @type {any} */ stores) =>
            stores.feed.updates({ ...base, exclude, after, limit: room + 1 }),
          );
          rows.push(...updates.slice(0, room));
          const last = updates.slice(0, room).at(-1);
          if (updates.length > room && last) {
            next = { section: 'updates', at: last.publishedAt.toISOString(), id: last.id };
          }
        } else if (!next && wantUpdates && rows.length === input.limit) {
          // The page is full of events and none are left: updates start on the next page.
          next = {
            section: 'updates',
            at: '9999-12-31T00:00:00.000Z',
            id: '00000000-0000-0000-0000-000000000000',
          };
        }
        const pinnedIds = new Set(exclude);
        return {
          pinned: input.cursor ? [] : await feedPosts(shownPins, me, pinnedIds),
          items: await feedPosts(rows, me, new Set()),
          nextCursor: next ? encodeFeedCursor(next) : null,
        };
      });
      // Phase 19 (ADR 0077): Gossip cards come from Gossip after the club cache is read, so a
      // hide, removal or expiry never waits for it. First page only, never when the viewer
      // filters to one kind or category, and at most one for every three club items.
      if (input.cursor || input.kind || input.category || !(deps.gossip || deps.events))
        return clubPage;
      const clubItems = clubPage.items.length + clubPage.pinned.length;
      const room = clubItems === 0 ? 10 : Math.ceil(clubItems / 3);
      const gossip = !deps.gossip
        ? []
        : await deps.gossip
            .feedItems({ userId: me.id, collegeId: me.collegeId }, room)
            .catch((/** @type {any} */ err) => {
              logger.warn({ err: err?.name }, 'gossip feed items unavailable');
              return [];
            });
      // Phase 23 (ADR 0112): a few upcoming student events, also first page only. Events checks
      // its own flags, the viewer's hide setting and blocks; a failure never breaks the feed.
      const events = deps.events
        ? await deps.events.feedItems(me.id).catch((/** @type {any} */ err) => {
            logger.warn({ err: err?.name }, 'events feed items unavailable');
            return [];
          })
        : [];
      return {
        ...clubPage,
        ...(gossip.length > 0
          ? { gossip: gossip.map((/** @type {any} */ g) => ({ kind: 'gossip', ...g })) }
          : {}),
        ...(events.length > 0
          ? { events: events.map((/** @type {any} */ c) => ({ kind: 'event', ...c })) }
          : {}),
      };
    },
  );

  /** A visible post I may see. @param {any} me @param {string} id */
  async function visiblePost(me, id) {
    const post = await read((/** @type {any} */ stores) => stores.posts.find(id));
    if (
      !post ||
      post.status !== 'published' ||
      post.disabledAt ||
      post.hiddenAt ||
      post.deletedAt ||
      (post.audience === 'college' && post.collegeId !== me.collegeId)
    ) {
      throw new ServiceError('NOT_FOUND');
    }
    const club = await read((/** @type {any} */ stores) => stores.clubs.find(post.clubId));
    if (!visible(club)) throw new ServiceError('NOT_FOUND');
    return post;
  }

  const getFeedPost = useCase(
    'clubs.getFeedPost',
    /** @param {{ id: string }} input */
    async (input, ctx) => {
      const me = await viewer(ctx);
      const post = await visiblePost(me, input.id);
      const [view] = await feedPosts([post], me);
      return view;
    },
  );

  const listClubPosts = useCase(
    'clubs.listClubPosts',
    /** @param {{ id: string, cursor?: string, limit: number, when: 'upcoming' | 'past' | 'updates' | 'posts' }} input */
    async (input, ctx) => {
      const me = await viewer(ctx);
      const club = await read((/** @type {any} */ stores) => stores.clubs.find(input.id));
      if (!readable(club, me)) throw new ServiceError('NOT_FOUND');
      if (input.when === 'posts') return clubPagePosts(club, me, input);
      const rows = await read((/** @type {any} */ stores) =>
        stores.feed.ofClub({
          clubId: club.id,
          collegeId: me.collegeId,
          when: input.when,
          now: clock.now(),
          after: decode(input.cursor),
          limit: input.limit + 1,
        }),
      );
      const page = rows.slice(0, input.limit);
      const last = page.at(-1);
      return {
        items: await feedPosts(page, me),
        nextCursor:
          rows.length > input.limit && last
            ? cursorOf({
                at: input.when === 'updates' ? last.publishedAt : last.startsAt,
                id: last.id,
              })
            : null,
      };
    },
  );

  /**
   * Phase 26: the club page's Posts tab — the club's pin first (on the first page), then every
   * published post, newest first. @param {any} club @param {any} me
   * @param {{ cursor?: string, limit: number }} input
   */
  async function clubPagePosts(club, me, input) {
    const after = decode(input.cursor);
    const [pin, rows] = await read(async (/** @type {any} */ stores) => {
      const p = await stores.pins.clubPinOf(club.id);
      return [
        p,
        await stores.feed.clubPosts({
          clubId: club.id,
          collegeId: me.collegeId,
          exclude: p?.postId ?? null,
          after,
          limit: input.limit + 1,
        }),
      ];
    });
    const pinPost =
      pin && !after
        ? await read((/** @type {any} */ stores) => stores.posts.find(pin.postId))
        : null;
    const pinned =
      pinPost &&
      pinPost.status === 'published' &&
      !pinPost.disabledAt &&
      !pinPost.hiddenAt &&
      !pinPost.deletedAt &&
      (pinPost.audience === 'all' || pinPost.collegeId === me.collegeId)
        ? pinPost
        : null;
    const page = rows.slice(0, input.limit);
    const last = page.at(-1);
    const shownRows = pinned ? [pinned, ...page] : page;
    return {
      items: await feedPosts(shownRows, me, new Set(pin ? [pin.postId] : [])),
      nextCursor:
        rows.length > input.limit && last ? cursorOf({ at: last.publishedAt, id: last.id }) : null,
    };
  }

  // --- interest and hiding --------------------------------------------------------------------

  /** @param {any} ctx */
  const limitToggles = (ctx) =>
    rateLimiter.hit(
      [{ key: `clubs:toggles:user:${ctx.actor?.userId}`, max: 120, windowMs: HOUR_MS }],
      { failClosed: true },
    );

  /** @param {boolean} on */
  const interest = (on) =>
    useCase(
      on ? 'clubs.markInterested' : 'clubs.unmarkInterested',
      /** @param {{ id: string }} input */
      async (input, ctx) => {
        await limitToggles(ctx);
        const me = await viewer(ctx);
        // Phase 25 (ADR 0128): pending profiles cannot mark interest (removing is allowed).
        if (on) await requireActiveProfile(me.id);
        const post = await visiblePost(me, input.id);
        const at = clock.now();
        const count = await uow.run(async (/** @type {any} */ { stores }) => {
          if (on) await stores.interests.add(post.id, me.id, at);
          else await stores.interests.remove(post.id, me.id);
          return (await stores.posts.find(post.id))?.interestCount ?? 0;
        });
        await bump(me.id);
        return { interested: on, interestCount: count };
      },
    );

  const listSavedEvents = useCase(
    'clubs.listSavedEvents',
    /** @param {{ cursor?: string, limit: number }} input */
    async (input, ctx) => {
      const me = await viewer(ctx);
      const rows = await read((/** @type {any} */ stores) =>
        stores.interests.saved({
          userId: me.id,
          collegeId: me.collegeId,
          after: decode(input.cursor),
          limit: input.limit + 1,
        }),
      );
      const page = rows.slice(0, input.limit);
      const last = page.at(-1);
      return {
        items: await feedPosts(page, me),
        nextCursor:
          rows.length > input.limit && last ? cursorOf({ at: last.savedAt, id: last.id }) : null,
      };
    },
  );

  /** @param {boolean} on */
  const mute = (on) =>
    useCase(
      on ? 'clubs.muteClub' : 'clubs.unmuteClub',
      /** @param {{ id: string }} input */
      async (input, ctx) => {
        await limitToggles(ctx);
        const me = await viewer(ctx);
        const club = await read((/** @type {any} */ stores) => stores.clubs.find(input.id));
        if (!club || (on && !visible(club))) throw new ServiceError('NOT_FOUND');
        // The official Vouch club carries safety and product news; it cannot be hidden.
        if (on && club.official) throw new ServiceError('FORBIDDEN');
        await uow.run(async (/** @type {any} */ { stores }) => {
          if (on) {
            await stores.mutes.add(me.id, club.id, clock.now());
            // Phase 25 (ADR 0124): hiding a club also stops following it.
            await stores.follows.remove(me.id, club.id);
          } else await stores.mutes.remove(me.id, club.id);
        });
        await bump(me.id);
        return { muted: on };
      },
    );

  const listMutedClubs = useCase(
    'clubs.listMutedClubs',
    /** @param {{ cursor?: string, limit: number }} input */
    async (input, ctx) => {
      const me = await viewer(ctx);
      const offset = input.cursor
        ? Number(Buffer.from(input.cursor, 'base64url').toString()) || 0
        : 0;
      const muted = await read((/** @type {any} */ stores) => stores.mutes.ofUser(me.id));
      const page = muted.slice(offset, offset + input.limit);
      const clubs = await read((/** @type {any} */ stores) =>
        stores.clubs.byIds(page.map((/** @type {any} */ m) => m.clubId)),
      );
      const colleges = await collegesOf(clubs.map((/** @type {any} */ c) => c.collegeId));
      const byId = new Map(clubs.map((/** @type {any} */ c) => [c.id, c]));
      return {
        items: page.flatMap((/** @type {any} */ m) => {
          const club = byId.get(m.clubId);
          return club ? [clubSummary(club, colleges, me)] : [];
        }),
        nextCursor:
          muted.length > offset + input.limit
            ? Buffer.from(String(offset + input.limit)).toString('base64url')
            : null,
      };
    },
  );

  // --- Phase 25: likes, saves, follows (ADRs 0123, 0124, 0128) --------------------------------

  /** @param {any} ctx */
  const limitLikes = (ctx) =>
    rateLimiter.hit(
      [
        {
          key: `clubs:likes:user:${ctx.actor?.userId}`,
          max: settings.likesPerHour ?? 240,
          windowMs: HOUR_MS,
        },
      ],
      { failClosed: true },
    );

  /** @param {boolean} on */
  const like = (on) =>
    useCase(
      on ? 'clubs.likePost' : 'clubs.unlikePost',
      /** @param {{ id: string }} input */
      async (input, ctx) => {
        await limitLikes(ctx);
        const me = await viewer(ctx);
        await requireActiveProfile(me.id);
        const post = await visiblePost(me, input.id);
        const at = clock.now();
        const count = await uow.run(async (/** @type {any} */ { stores }) => {
          if (on) await stores.likes.add(post.id, me.id, at);
          else await stores.likes.remove(post.id, me.id);
          return (await stores.posts.find(post.id))?.likeCount ?? 0;
        });
        await bump(me.id);
        return { liked: on, likeCount: Number(count) };
      },
    );

  /** @param {boolean} on */
  const save = (on) =>
    useCase(
      on ? 'clubs.savePost' : 'clubs.unsavePost',
      /** @param {{ id: string }} input */
      async (input, ctx) => {
        await limitToggles(ctx);
        const me = await viewer(ctx);
        const post = await visiblePost(me, input.id);
        const at = clock.now();
        await uow.run(async (/** @type {any} */ { stores }) => {
          if (on) await stores.saves.add(post.id, me.id, at);
          else await stores.saves.remove(post.id, me.id);
        });
        await bump(me.id);
        return { saved: on };
      },
    );

  /** @param {boolean} on */
  const follow = (on) =>
    useCase(
      on ? 'clubs.followClub' : 'clubs.unfollowClub',
      /** @param {{ id: string }} input */
      async (input, ctx) => {
        await limitToggles(ctx);
        const me = await viewer(ctx);
        await requireActiveProfile(me.id);
        const club = await read((/** @type {any} */ stores) => stores.clubs.find(input.id));
        // Phase 26: unclaimed pages can be followed too (clubs.v1).
        if (!readable(club, me)) throw new ServiceError('NOT_FOUND');
        // Phase 26 (clubs.v1): verified students of the club's college and campus only.
        if (on && (await clubsOn(me))) {
          const verdict = followEligibility({
            eligibility: await eligibility(me.id),
            user: /** @type {any} */ (me),
            club,
          });
          if (verdict !== 'ok')
            throw new ServiceError('FORBIDDEN', { details: { reason: verdict } });
        }
        const at = clock.now();
        const count = await uow.run(async (/** @type {any} */ { stores }) => {
          if (on) {
            await stores.follows.add(me.id, club.id, at);
            // Following a hidden club shows it again.
            await stores.mutes.remove(me.id, club.id);
          } else await stores.follows.remove(me.id, club.id);
          return stores.follows.count(club.id);
        });
        await bump(me.id);
        return { following: on, followerCount: Number(count) };
      },
    );

  const listFollowedClubs = useCase(
    'clubs.listFollowedClubs',
    /** @param {{ cursor?: string, limit: number }} input */
    async (input, ctx) => {
      const me = await viewer(ctx);
      const offset = input.cursor
        ? Number(Buffer.from(input.cursor, 'base64url').toString()) || 0
        : 0;
      const follows = await read((/** @type {any} */ stores) => stores.follows.ofUser(me.id));
      const ids = follows.map((/** @type {any} */ f) => f.clubId);
      const clubs = await read((/** @type {any} */ stores) => stores.clubs.byIds(ids));
      const byId = new Map(clubs.map((/** @type {any} */ c) => [c.id, c]));
      /** @type {string[]} */
      const shownIds = ids.filter((/** @type {string} */ id) => visible(byId.get(id)));
      const page = shownIds.slice(offset, offset + input.limit);
      const colleges = await collegesOf(page.map((id) => byId.get(id)?.collegeId));
      return {
        items: page.map((id) => clubSummary(byId.get(id), colleges, me)),
        nextCursor:
          shownIds.length > offset + input.limit
            ? Buffer.from(String(offset + input.limit)).toString('base64url')
            : null,
      };
    },
  );

  return {
    getFeed,
    getFeedPost,
    listClubPosts,
    markInterested: interest(true),
    unmarkInterested: interest(false),
    listSavedEvents,
    muteClub: mute(true),
    unmuteClub: mute(false),
    listMutedClubs,
    likePost: like(true),
    unlikePost: like(false),
    savePost: save(true),
    unsavePost: save(false),
    followClub: follow(true),
    unfollowClub: follow(false),
    listFollowedClubs,
    // Shared with the unified feed (feed-v2.js).
    internals: { cached, feedPosts, bump, visiblePost },
  };
}
