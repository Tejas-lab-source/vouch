// @ts-check

/**
 * Phase 25 (ADR 0122): the pure rules of the unified feed — scores, the composite cursor and the
 * page merge. No I/O here, so every rule is tested on its own.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** India time (UTC+05:30), the only market: "today" and "this weekend" follow it. */
export const IST_OFFSET_MS = 330 * 60_000;

/**
 * How soon an event is: 1.0 while under way, falling to 0.6 at 14 days, then halving every
 * 14 days (0.3 at 28 days).
 * @param {Date} startsAt @param {Date} asOf
 */
export function proximity(startsAt, asOf) {
  const days = (startsAt.getTime() - asOf.getTime()) / DAY_MS;
  if (days <= 0) return 1;
  if (days <= 14) return 1 - (0.4 * days) / 14;
  return 0.6 * 0.5 ** ((days - 14) / 14);
}

/** Phase 26: the default feed weight of posts from clubs I follow (CLUB_FOLLOW_BOOST). */
export const FOLLOWED_CLUB_BOOST = 2;

/**
 * A club post's score as of a time: updates by recency (e^(−age/72 h)), events by proximity;
 * × 1.5 for my college's clubs and × CLUB_FOLLOW_BOOST (default 2) for clubs I follow.
 * @param {{ kind: string, publishedAt: Date | null, startsAt?: Date | null, collegeId?: string | null, clubId: string }} post
 * @param {{ asOf: Date, collegeId: string, followed: ReadonlySet<string>, followBoost?: number }} me
 */
export function clubScore(post, me) {
  const base =
    post.kind === 'event' && post.startsAt
      ? proximity(post.startsAt, me.asOf)
      : Math.exp(
          -Math.max(0, me.asOf.getTime() - (post.publishedAt?.getTime() ?? 0)) / (72 * HOUR_MS),
        );
  const college = post.collegeId && post.collegeId === me.collegeId ? 1.5 : 1;
  const follow = me.followed.has(post.clubId) ? (me.followBoost ?? FOLLOWED_CLUB_BOOST) : 1;
  return base * college * follow;
}

/** Scores are compared as integers so the cursor is exact. @param {number} score */
export const scoreKey = (score) => Math.round(score * 1_000_000);

/**
 * Orders by key descending, then id descending (both stable for one "as of" time).
 * @param {{ key: number, id: string }} a @param {{ key: number, id: string }} b
 */
export const byKeyDesc = (a, b) => b.key - a.key || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

/**
 * Whether `item` comes after the position in key-descending order.
 * @param {{ key: number, id: string }} item @param {{ key: number, id: string } | null} pos
 */
export const afterDesc = (item, pos) =>
  !pos || item.key < pos.key || (item.key === pos.key && item.id < pos.id);

// --- the cursor --------------------------------------------------------------------------------

/**
 * @typedef {{ key: number, id: string } | null | 'end'} Position
 *   null: from the start; 'end': this source is used up.
 * @typedef {{ tab: 'f' | 'c' | 'e', asOf: number, club: Position, event: Position, gossip: Position, since: number, run: number }} FeedCursor
 */

const HEX_ID = /^[0-9a-f]{32}$/;

/** @param {string} a @param {string} b @returns {Position | undefined} */
const decodePos = (a, b) => {
  if (!/^[0-9a-z]{1,12}$/.test(a) || !HEX_ID.test(b)) return undefined;
  const key = parseInt(a, 36);
  const h = /** @type {string} */ (b);
  const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  return Number.isSafeInteger(key) ? { key, id } : undefined;
};

/**
 * A compact, url-safe cursor (at most about 140 characters): `<tab><asOf>`, then each position
 * as two fields (key in base 36, id as 32 hex digits; `n n` from the start, `x x` used up), then
 * the gossip counters, all separated by `_`.
 * @param {FeedCursor} c
 */
export function encodeCursor(c) {
  /** @param {Position} p */
  const two = (p) =>
    p === null
      ? ['n', 'n']
      : p === 'end'
        ? ['x', 'x']
        : [p.key.toString(36), p.id.replaceAll('-', '')];
  return [
    `${c.tab}${Math.floor(c.asOf / 1000).toString(36)}`,
    ...two(c.club),
    ...two(c.event),
    ...two(c.gossip),
    c.since.toString(36),
    c.run.toString(36),
  ].join('_');
}

/**
 * @param {string | undefined} raw @param {'f' | 'c' | 'e'} tab
 * @returns {FeedCursor | null | undefined} null: no cursor; undefined: not a valid cursor.
 */
export function decodeCursor(raw, tab) {
  if (!raw) return null;
  const parts = raw.split('_');
  if (parts.length !== 9) return undefined;
  const [head, c1, c2, e1, e2, g1, g2, since, run] = /** @type {string[]} */ (
    /** @type {unknown} */ (parts)
  );
  if (head?.[0] !== tab || !/^[0-9a-z]{1,10}$/.test(head.slice(1))) return undefined;
  /** @param {string} a @param {string} b */
  const pos = (a, b) =>
    a === 'n' && b === 'n' ? null : a === 'x' && b === 'x' ? 'end' : decodePos(a, b);
  const club = pos(c1, c2);
  const event = pos(e1, e2);
  const gossip = pos(g1, g2);
  const s = parseInt(since, 36);
  const r = parseInt(run, 36);
  if (club === undefined || event === undefined || gossip === undefined) return undefined;
  if (!Number.isInteger(s) || s < 0 || s > 100 || !Number.isInteger(r) || r < 0 || r > 2) {
    return undefined;
  }
  return { tab, asOf: parseInt(head.slice(1), 36) * 1000, club, event, gossip, since: s, run: r };
}

// --- the merge ---------------------------------------------------------------------------------

/**
 * @template T
 * @typedef {{ item: T, key: number, id: string }} Ranked
 */

/**
 * Builds one page from three sources already in order, applying the mixing rules:
 * - the non-gossip sources (club content and student events) merge by score; student events are
 *   capped at `eventsCap` per page while club content remains;
 * - one gossip item after every `ratio − 1` other items, never more than 2 in a row; gossip never
 *   fills the page alone (the page ends instead);
 * - `since` / `run` carry the gossip counters across pages.
 * Each source says whether more exist beyond what was passed (`more`).
 * @template C, E, G
 * @param {{
 *   club: { items: Ranked<C>[], more: boolean },
 *   event: { items: Ranked<E>[], more: boolean },
 *   gossip: { items: Ranked<G>[], more: boolean },
 *   limit: number, ratio: number, eventsCap: number, since: number, run: number,
 * }} input
 */
export function mixPage(input) {
  const { club, event, gossip, limit, ratio, eventsCap } = input;
  /** @type {{ source: 'club' | 'event' | 'gossip', item: C | E | G, key: number, id: string }[]} */
  const out = [];
  let ci = 0;
  let ei = 0;
  let gi = 0;
  let events = 0;
  let since = input.since;
  let run = input.run;
  while (out.length < limit) {
    const g = gossip.items.at(gi);
    if (g && run < 2 && since >= ratio - 1) {
      out.push({ source: 'gossip', ...g });
      gi += 1;
      run += 1;
      since = 0;
      continue;
    }
    const c = club.items.at(ci);
    const e = event.items.at(ei);
    const clubLeft = Boolean(c) || club.more;
    const eventAllowed = e && (events < eventsCap || !clubLeft);
    /** @type {'club' | 'event' | null} */
    let pick = null;
    if (c && eventAllowed) pick = /** @type {Ranked<E>} */ (e).key > c.key ? 'event' : 'club';
    else if (c) pick = 'club';
    else if (eventAllowed && !club.more) pick = 'event';
    if (!pick) break;
    if (pick === 'club') {
      out.push({ source: 'club', .../** @type {Ranked<C>} */ (c) });
      ci += 1;
    } else {
      out.push({ source: 'event', .../** @type {Ranked<E>} */ (e) });
      ei += 1;
      events += 1;
    }
    run = 0;
    since += 1;
  }
  const clubDone = ci >= club.items.length && !club.more;
  const eventDone = ei >= event.items.length && !event.more;
  const gossipDone = gi >= gossip.items.length && !gossip.more;
  // The feed goes on while a non-gossip source has more (gossip alone never continues it).
  const hasMore = !(clubDone && eventDone);
  return {
    items: out,
    used: { club: ci, event: ei, gossip: gi },
    done: { club: clubDone, event: eventDone, gossip: gossipDone },
    since,
    run,
    hasMore,
  };
}

/**
 * "Today" and "this weekend" in India time.
 * @param {Date} now
 */
export function istWindows(now) {
  const local = now.getTime() + IST_OFFSET_MS;
  const todayStart = Math.floor(local / DAY_MS) * DAY_MS - IST_OFFSET_MS;
  const day = new Date(local).getUTCDay();
  // Saturday 00:00 of this weekend (yesterday on a Sunday).
  const saturday = day === 0 ? todayStart - DAY_MS : todayStart + ((6 - day) % 7) * DAY_MS;
  return {
    todayStart: new Date(todayStart),
    todayEnd: new Date(todayStart + DAY_MS),
    weekendStart: new Date(Math.max(saturday, now.getTime())),
    weekendEnd: new Date(saturday + 2 * DAY_MS),
  };
}
