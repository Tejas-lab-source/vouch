// @ts-check
import { ServiceError } from '@vouch/contracts';
import {
  afterDesc,
  byKeyDesc,
  clubScore,
  decodeCursor,
  encodeCursor,
  istWindows,
  mixPage,
  proximity,
  scoreKey,
} from '../domain/feed-mix.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Updates older than this are not ranked in For You (events are, until they end). */
const UPDATE_WINDOW_DAYS = 30;
/** The Events tab looks this far ahead for student events. */
const EVENTS_TAB_DAYS = 60;

/**
 * Phase 25: the unified feed (`GET /v1/feed/v2`, ADR 0122) and the highlights
 * (`GET /v1/feed/highlights`, ADR 0125), behind the `feed.v2` flag. Gossip and student events
 * come from their modules' public APIs with their own eligibility rules (no author, no
 * address); club posts never name a poster.
 * @param {any} deps
 * @param {ReturnType<typeof import('./common.js').makeCommon>} common
 * @param {ReturnType<typeof import('./feed.js').makeFeed>} feed
 */
export function makeFeedV2(deps, common, feed) {
  const { read, clock, settings, gossip, events } = deps;
  const useCase = /** @type {import('../../../platform/use-case.js').UseCaseFactory} */ (
    deps.useCase
  );
  const { viewer, requireFeedV2, collegesOf, clubSummary, visible } = common;
  const { cached, feedPosts } = feed.internals;
  const ratio = Math.max(1, settings.gossipRatio ?? 4);
  const eventsCap = Math.max(0, settings.eventsPerPage ?? 2);

  // --- items ----------------------------------------------------------------------------------

  /**
   * Club rows as v2 items: pinned official updates are announcements.
   * @param {readonly any[]} rows @param {{ id: string, clubsV1: boolean }} me @param {Set<string>} [pinnedIds]
   */
  async function clubItems(rows, me, pinnedIds) {
    const views = await feedPosts(rows, me, pinnedIds, { v2: true });
    return views.map((/** @type {any} */ post) => ({
      type:
        post.pinned && post.club.official && post.kind === 'update'
          ? /** @type {const} */ ('announcement')
          : post.kind === 'event'
            ? /** @type {const} */ ('club_event')
            : /** @type {const} */ ('club_post'),
      key: `p:${post.postId}`,
      post,
    }));
  }

  /** @param {any} card */
  const eventItem = (card) => ({
    type: /** @type {const} */ ('event'),
    key: `e:${card.eventId}`,
    event: card,
  });
  /** @param {any} post */
  const gossipItem = (post) => ({
    type: /** @type {const} */ ('gossip'),
    key: `g:${post.id}`,
    gossip: post,
  });

  /** Pins for me (first page only). @param {any} me */
  async function pinsOf(me) {
    return read((/** @type {any} */ stores) =>
      stores.feed.pinned({ collegeId: me.collegeId, userId: me.id, perScope: settings.maxPins }),
    );
  }

  /**
   * My club content ranked as of `asOf` (deterministic for one paging session).
   * @param {any} me @param {Date} asOf @param {readonly string[]} exclude
   */
  async function rankedClub(me, asOf, exclude) {
    const [rows, followedIds] = await read(async (/** @type {any} */ stores) => [
      await stores.feed.candidates({
        collegeId: me.collegeId,
        userId: me.id,
        asOf,
        since: new Date(asOf.getTime() - UPDATE_WINDOW_DAYS * DAY_MS),
        exclude,
        kind: null,
        limit: settings.candidates ?? 300,
      }),
      await stores.follows.clubIdsOf(me.id),
    ]);
    const followed = new Set(/** @type {string[]} */ (followedIds));
    return rows
      .map((/** @type {any} */ row) => ({
        item: row,
        id: /** @type {string} */ (row.id),
        key: scoreKey(
          clubScore(row, {
            asOf,
            collegeId: me.collegeId,
            followed,
            followBoost: settings.followBoost,
          }),
        ),
      }))
      .sort(byKeyDesc);
  }

  /** @param {import('../domain/feed-mix.js').Position} p */
  const posOf = (p) => (p && p !== 'end' ? p : null);

  // --- For You and Clubs ----------------------------------------------------------------------

  /**
   * @param {any} me @param {{ cursor?: string, limit: number }} input @param {'f' | 'c'} tab
   */
  async function mixed(me, input, tab) {
    const cursor = decodeCursor(input.cursor, tab);
    if (cursor === undefined) throw new ServiceError('VALIDATION_FAILED');
    const now = clock.now();
    const asOf = cursor ? new Date(cursor.asOf) : new Date(Math.floor(now.getTime() / 1000) * 1000);
    const first = !cursor;
    const pinRows = await pinsOf(me);
    const pinIds = pinRows.map((/** @type {any} */ p) => p.id);
    const pinned = new Set(/** @type {string[]} */ (pinIds));

    const clubPos = cursor?.club ?? null;
    const clubAfter = posOf(clubPos);
    const club =
      clubPos === 'end'
        ? []
        : (await rankedClub(me, asOf, pinIds)).filter(
            (/** @type {{ key: number, id: string }} */ r) => afterDesc(r, clubAfter),
          );
    const room = Math.max(1, input.limit - (first ? pinRows.length : 0));

    // Student events (For You only): soonest first, scored by the same proximity.
    /** @type {{ items: any[], more: boolean }} */
    let event = { items: [], more: false };
    const eventPos = cursor?.event ?? null;
    if (tab === 'f' && eventPos !== 'end' && eventsCap > 0 && events?.feedPage) {
      const after = posOf(eventPos);
      const pageOf = await events.feedPage(me.id, {
        after: after ? { at: new Date(after.key), id: after.id } : null,
        max: room,
      });
      event = {
        items: pageOf.cards.map((/** @type {any} */ card) => ({
          item: card,
          id: card.eventId,
          key: scoreKey(proximity(new Date(card.startsAt), asOf)),
        })),
        more: pageOf.more,
      };
    }

    // Gossip (For You only): newest first, the same eligibility as the gossip list.
    /** @type {{ items: any[], more: boolean }} */
    let goss = { items: [], more: false };
    const gossipPos = cursor?.gossip ?? null;
    if (tab === 'f' && gossipPos !== 'end' && gossip?.feedItems) {
      const want = Math.ceil(room / ratio) + 2;
      const after = posOf(gossipPos);
      const posts = await gossip.feedItems({ userId: me.id, collegeId: me.collegeId }, want, {
        order: 'newest',
        after: after ? { at: new Date(after.key), id: after.id } : null,
        max: want,
      });
      goss = {
        items: posts.map((/** @type {any} */ p) => ({
          item: p,
          id: p.id,
          key: new Date(p.postedAt).getTime(),
        })),
        more: posts.length === want,
      };
    }

    const result = mixPage({
      club: { items: club, more: false },
      event,
      gossip: goss,
      limit: room,
      ratio,
      eventsCap,
      since: cursor?.since ?? 0,
      run: cursor?.run ?? 0,
    });

    // Views: club rows in one batch (my likes, saves, follows), then in page order.
    const clubRows = result.items.filter((i) => i.source === 'club').map((i) => i.item);
    const clubViews = new Map(
      (await clubItems(clubRows, me, pinned)).map((v) => [v.post.postId, v]),
    );
    const streamItems = result.items.map((i) =>
      i.source === 'club'
        ? clubViews.get(/** @type {any} */ (i.item).id)
        : i.source === 'event'
          ? eventItem(i.item)
          : gossipItem(i.item),
    );
    const pinItems = first ? await clubItems(pinRows, me, pinned) : [];

    /** @param {'club' | 'event' | 'gossip'} source @param {import('../domain/feed-mix.js').Position} prev */
    const nextPos = (source, prev) => {
      const done =
        source === 'club'
          ? result.done.club
          : source === 'event'
            ? result.done.event
            : result.done.gossip;
      if (done) return /** @type {const} */ ('end');
      const last = result.items.filter((i) => i.source === source).at(-1);
      if (!last) return prev;
      if (source === 'club') return { key: last.key, id: last.id };
      const at =
        source === 'event'
          ? new Date(/** @type {any} */ (last.item).startsAt).getTime()
          : new Date(/** @type {any} */ (last.item).postedAt).getTime();
      return { key: at, id: last.id };
    };
    const nextCursor = result.hasMore
      ? encodeCursor({
          tab,
          asOf: asOf.getTime(),
          club: nextPos('club', clubPos),
          event: tab === 'f' ? nextPos('event', eventPos) : 'end',
          gossip: tab === 'f' ? nextPos('gossip', gossipPos) : 'end',
          since: Math.min(result.since, 100),
          run: result.run,
        })
      : null;
    return { items: [...pinItems, ...streamItems].filter(Boolean), nextCursor };
  }

  // --- Events ---------------------------------------------------------------------------------

  /** @param {any} me @param {{ cursor?: string, limit: number }} input */
  async function eventsTab(me, input) {
    const cursor = decodeCursor(input.cursor, 'e');
    if (cursor === undefined) throw new ServiceError('VALIDATION_FAILED');
    const now = clock.now();
    const clubPos = cursor?.club ?? null;
    const eventPos = cursor?.event ?? null;
    const clubAfter = posOf(clubPos);
    const eventAfter = posOf(eventPos);
    const fetch = input.limit + 1;
    const clubRows =
      clubPos === 'end'
        ? []
        : await read((/** @type {any} */ stores) =>
            stores.feed.events({
              collegeId: me.collegeId,
              userId: me.id,
              now,
              category: null,
              collegeOnly: false,
              exclude: [],
              after: clubAfter ? { at: new Date(clubAfter.key), id: clubAfter.id } : null,
              limit: fetch,
            }),
          );
    const studentPage =
      eventPos === 'end' || !events?.feedPage
        ? { cards: [], more: false }
        : await events.feedPage(me.id, {
            after: eventAfter ? { at: new Date(eventAfter.key), id: eventAfter.id } : null,
            until: new Date(now.getTime() + EVENTS_TAB_DAYS * DAY_MS),
            max: fetch,
          });
    /** @type {{ source: 'club' | 'event', at: number, id: string, item: any }[]} */
    const merged = [
      ...clubRows.map((/** @type {any} */ r) => ({
        source: /** @type {const} */ ('club'),
        at: r.startsAt.getTime(),
        id: r.id,
        item: r,
      })),
      ...studentPage.cards.map((/** @type {any} */ c) => ({
        source: /** @type {const} */ ('event'),
        at: new Date(c.startsAt).getTime(),
        id: c.eventId,
        item: c,
      })),
    ].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    // Only items both sources agree on: stop where the shorter source's fetched list ends.
    const clubMore = clubRows.length === fetch;
    const clubLast = clubMore ? clubRows.at(-1)?.startsAt.getTime() : Infinity;
    const eventLast = studentPage.more
      ? new Date(studentPage.cards.at(-1)?.startsAt ?? 0).getTime()
      : Infinity;
    const horizon = Math.min(clubLast ?? Infinity, eventLast);
    const safe = merged.filter((m) => m.at < horizon || horizon === Infinity);
    const pageItems = safe.slice(0, input.limit);
    const views = new Map(
      (
        await clubItems(
          pageItems.filter((m) => m.source === 'club').map((m) => m.item),
          me,
        )
      ).map((v) => [v.post.postId, v]),
    );
    const items = pageItems.map((m) => (m.source === 'club' ? views.get(m.id) : eventItem(m.item)));
    const lastOf = (/** @type {'club' | 'event'} */ s) =>
      pageItems.filter((m) => m.source === s).at(-1);
    const usedAllClub =
      !clubMore && !merged.some((m) => m.source === 'club' && !pageItems.includes(m));
    const usedAllEvent =
      !studentPage.more && !merged.some((m) => m.source === 'event' && !pageItems.includes(m));
    const more = !(usedAllClub && usedAllEvent);
    /** @param {'club' | 'event'} s @param {boolean} usedAll @param {import('../domain/feed-mix.js').Position} prev */
    const next = (s, usedAll, prev) => {
      if (usedAll) return /** @type {const} */ ('end');
      const last = lastOf(s);
      return last ? { key: last.at, id: last.id } : prev;
    };
    return {
      items: items.filter(Boolean),
      nextCursor: more
        ? encodeCursor({
            tab: 'e',
            asOf: now.getTime(),
            club: next('club', usedAllClub, clubPos),
            event: next('event', usedAllEvent, eventPos),
            gossip: 'end',
            since: 0,
            run: 0,
          })
        : null,
    };
  }

  // --- the endpoint ---------------------------------------------------------------------------

  const getFeedV2 = useCase(
    'clubs.getFeedV2',
    /** @param {{ tab: 'for_you' | 'events' | 'clubs' | 'gossip', cursor?: string, limit: number }} input */
    async (input, ctx) => {
      const me = await viewer(ctx);
      await requireFeedV2(me);
      if (input.tab === 'gossip') {
        if (!gossip?.list) throw new ServiceError('FEATURE_DISABLED');
        const listed = await gossip.list({ cursor: input.cursor, limit: input.limit }, ctx);
        return { items: listed.items.map(gossipItem), nextCursor: listed.nextCursor };
      }
      const key = JSON.stringify(['v2', input.tab, input.cursor ?? '', input.limit]);
      return cached(me.id, key, () =>
        input.tab === 'events'
          ? eventsTab(me, input)
          : mixed(me, input, input.tab === 'clubs' ? 'c' : 'f'),
      );
    },
  );

  // --- highlights -----------------------------------------------------------------------------

  const getFeedHighlights = useCase(
    'clubs.getFeedHighlights',
    /** @param {Record<string, never>} _input */
    async (_input, ctx) => {
      const me = await viewer(ctx);
      await requireFeedV2(me);
      return cached(me.id, JSON.stringify(['highlights']), () => highlights(me));
    },
  );

  /** @param {any} me */
  async function highlights(me) {
    const now = clock.now();
    const { todayEnd, weekendStart, weekendEnd } = istWindows(now);
    const dayAgo = new Date(now.getTime() - DAY_MS);
    const viewerRef = { userId: me.id, collegeId: me.collegeId };

    const [clubEvents, recent, followedIds, suggestions] = await read(
      async (/** @type {any} */ stores) => [
        await stores.feed.events({
          collegeId: me.collegeId,
          userId: me.id,
          now,
          category: null,
          collegeOnly: false,
          exclude: [],
          after: null,
          limit: 60,
        }),
        await stores.feed.candidates({
          collegeId: me.collegeId,
          userId: me.id,
          asOf: now,
          since: dayAgo,
          exclude: [],
          kind: null,
          limit: 120,
        }),
        await stores.follows.clubIdsOf(me.id),
        await stores.feed.suggestions({ collegeId: me.collegeId, userId: me.id, limit: 5 }),
      ],
    );
    const followed = new Set(/** @type {string[]} */ (followedIds));
    const [todayStudents, weekendStudents, tea, trending] = await Promise.all([
      events?.feedPage
        ? events.feedPage(me.id, { until: todayEnd, max: 10 })
        : { cards: [], more: false },
      events?.feedPage
        ? events.feedPage(me.id, { from: weekendStart, until: weekendEnd, max: 10 })
        : { cards: [], more: false },
      gossip?.feedItems
        ? gossip.feedItems(viewerRef, 1, { order: 'trending', since: dayAgo, max: 1 })
        : [],
      gossip?.feedItems
        ? gossip.feedItems(viewerRef, 3, { order: 'trending', since: dayAgo, max: 3 })
        : [],
    ]);

    /** Club events and student events in a window, soonest first. @param {readonly any[]} cards @param {Date} from @param {Date} until */
    const inWindow = async (cards, from, until) => {
      const rows = clubEvents.filter(
        (/** @type {any} */ r) =>
          r.startsAt < until && (r.endsAt ?? r.startsAt) >= from && !r.clubDemo,
      );
      const views = await clubItems(rows, me);
      return [
        ...views.map((v) => ({ at: new Date(v.post.event.startsAt).getTime(), v })),
        ...cards.map((c) => ({ at: new Date(c.startsAt).getTime(), v: eventItem(c) })),
      ]
        .sort((a, b) => a.at - b.at || (a.v.key < b.v.key ? -1 : 1))
        .map((x) => x.v);
    };
    const today = await inWindow(todayStudents.cards, now, todayEnd);
    const weekend = await inWindow(weekendStudents.cards, weekendStart, weekendEnd);

    // Clubs that posted in the last 24 h (never demo clubs), followed clubs first.
    /** @type {Map<string, any[]>} */
    const byClub = new Map();
    for (const row of recent) {
      if (row.clubDemo || !row.publishedAt || row.publishedAt < dayAgo) continue;
      byClub.set(row.clubId, [...(byClub.get(row.clubId) ?? []), row]);
    }
    const clubIds = [...byClub.keys()]
      .map((id) => ({
        id,
        latest: Math.max(...(byClub.get(id) ?? []).map((r) => r.publishedAt.getTime())),
      }))
      .sort(
        (a, b) =>
          Number(followed.has(b.id)) - Number(followed.has(a.id)) ||
          b.latest - a.latest ||
          (a.id < b.id ? -1 : 1),
      )
      .slice(0, 10);
    const clubStories = await Promise.all(
      clubIds.map(async ({ id, latest }) => {
        const rows = (byClub.get(id) ?? []).slice(0, 10);
        const items = await clubItems(rows, me);
        return {
          id: `club-${id}`,
          kind: /** @type {const} */ ('club'),
          club: items[0]?.post.club ?? null,
          latestAt: new Date(latest).toISOString(),
          items,
        };
      }),
    );

    const latestOf = (/** @type {any[]} */ items) =>
      new Date(
        Math.max(
          now.getTime() - DAY_MS,
          ...items.map((i) =>
            new Date(i.post?.publishedAt ?? i.event?.startsAt ?? now.toISOString()).getTime(),
          ),
        ),
      ).toISOString();
    const stories = [
      ...(today.length > 0
        ? [
            {
              id: 'today',
              kind: /** @type {const} */ ('today'),
              club: null,
              latestAt: latestOf(today),
              items: today.slice(0, 10),
            },
          ]
        : []),
      ...(weekend.length > 0
        ? [
            {
              id: 'weekend',
              kind: /** @type {const} */ ('weekend'),
              club: null,
              latestAt: latestOf(weekend),
              items: weekend.slice(0, 10),
            },
          ]
        : []),
      ...clubStories.filter((s) => s.items.length > 0 && s.club),
      ...(tea.length > 0
        ? [
            {
              id: 'tea',
              kind: /** @type {const} */ ('tea'),
              club: null,
              latestAt: tea[0].postedAt,
              items: tea.map(gossipItem),
            },
          ]
        : []),
    ];

    const visibleSuggestions = suggestions.filter(visible);
    const colleges = await collegesOf(
      visibleSuggestions.map((/** @type {any} */ c) => c.collegeId),
    );
    const counts = await read((/** @type {any} */ stores) =>
      Promise.all(visibleSuggestions.map((/** @type {any} */ c) => stores.follows.count(c.id))),
    );
    return {
      stories,
      happeningToday: today.slice(0, 5),
      clubsToFollow: visibleSuggestions.map((/** @type {any} */ c, /** @type {number} */ i) => ({
        ...clubSummary(c, colleges, me),
        followerCount: Number(counts.at(i) ?? 0),
      })),
      trendingTea: trending,
    };
  }

  return { getFeedV2, getFeedHighlights };
}
