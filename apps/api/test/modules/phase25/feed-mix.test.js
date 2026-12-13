// @ts-check
import { describe, expect, it } from 'vitest';
import {
  afterDesc,
  byKeyDesc,
  clubScore,
  decodeCursor,
  FOLLOWED_CLUB_BOOST,
  encodeCursor,
  istWindows,
  mixPage,
  proximity,
  scoreKey,
} from '../../../src/modules/clubs/domain/feed-mix.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const asOf = new Date('2027-01-06T06:30:00Z'); // Wednesday 12:00 India time
const uuid = (/** @type {number} */ n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** @param {string} prefix @param {number} n @param {number} [start] */
const ranked = (prefix, n, start = 1_000_000) =>
  Array.from({ length: n }, (_, i) => ({
    item: `${prefix}${i}`,
    key: start - i * 10,
    id: uuid(i + (prefix === 'c' ? 0 : prefix === 'e' ? 1000 : 2000)),
  }));

/** @param {Partial<Parameters<typeof mixPage>[0]>} over */
const mix = (over) =>
  mixPage({
    club: { items: [], more: false },
    event: { items: [], more: false },
    gossip: { items: [], more: false },
    limit: 20,
    ratio: 4,
    eventsCap: 2,
    since: 0,
    run: 0,
    ...over,
  });

const sources = (/** @type {ReturnType<typeof mixPage>} */ r) =>
  r.items.map((i) => i.source[0]).join('');

describe('scores (ADR 0122)', () => {
  it('event proximity: 1 while under way, 0.6 at 14 days, 0.3 at 28 days', () => {
    expect(proximity(new Date(asOf.getTime() - HOUR), asOf)).toBe(1);
    expect(proximity(new Date(asOf.getTime() + 7 * DAY), asOf)).toBeCloseTo(0.8);
    expect(proximity(new Date(asOf.getTime() + 14 * DAY), asOf)).toBeCloseTo(0.6);
    expect(proximity(new Date(asOf.getTime() + 28 * DAY), asOf)).toBeCloseTo(0.3);
  });

  it('updates decay over 72 h; college ×1.5 and followed ×2 boosts', () => {
    const post = { kind: 'update', publishedAt: new Date(asOf.getTime() - 72 * HOUR), clubId: 'k' };
    const base = clubScore(post, { asOf, collegeId: 'c1', followed: new Set() });
    expect(base).toBeCloseTo(Math.exp(-1));
    expect(
      clubScore({ ...post, collegeId: 'c1' }, { asOf, collegeId: 'c1', followed: new Set() }),
    ).toBeCloseTo(base * 1.5);
    expect(clubScore(post, { asOf, collegeId: 'c1', followed: new Set(['k']) })).toBeCloseTo(
      base * 2,
    );
    expect(
      clubScore({ ...post, collegeId: 'c1' }, { asOf, collegeId: 'c1', followed: new Set(['k']) }),
    ).toBeCloseTo(base * 3);
    // Phase 26: the follow weight is a setting (CLUB_FOLLOW_BOOST), 2 by default.
    expect(FOLLOWED_CLUB_BOOST).toBe(2);
    const me = { asOf, collegeId: 'c1', followed: new Set(['k']), followBoost: 4 };
    expect(clubScore(post, me)).toBeCloseTo(base * 4);
  });

  it('a followed club’s older post outranks a fresh post from an unfollowed club', () => {
    const me = { asOf, collegeId: 'c1', followed: new Set(['f']) };
    const fresh = clubScore({ kind: 'update', publishedAt: asOf, clubId: 'x' }, me);
    const older = clubScore(
      { kind: 'update', publishedAt: new Date(asOf.getTime() - 24 * HOUR), clubId: 'f' },
      me,
    );
    expect(older).toBeGreaterThan(fresh);
  });

  it('an event this week outranks a three-day-old update (events boost)', () => {
    const me = { asOf, collegeId: 'c1', followed: new Set() };
    const event = clubScore(
      {
        kind: 'event',
        publishedAt: new Date(asOf.getTime() - 5 * DAY),
        startsAt: new Date(asOf.getTime() + 3 * DAY),
        clubId: 'a',
      },
      me,
    );
    const update = clubScore(
      { kind: 'update', publishedAt: new Date(asOf.getTime() - 3 * DAY), clubId: 'b' },
      me,
    );
    expect(event).toBeGreaterThan(update);
  });

  it('ordering is total and stable: key desc, then id desc', () => {
    const items = [
      { key: 5, id: uuid(1) },
      { key: 9, id: uuid(2) },
      { key: 5, id: uuid(3) },
    ];
    expect([...items].sort(byKeyDesc).map((i) => i.id)).toEqual([uuid(2), uuid(3), uuid(1)]);
    expect(afterDesc({ key: 5, id: uuid(1) }, { key: 5, id: uuid(3) })).toBe(true);
    expect(afterDesc({ key: 9, id: uuid(2) }, { key: 5, id: uuid(3) })).toBe(false);
    expect(scoreKey(0.1234567)).toBe(123457);
  });
});

describe('mixPage', () => {
  it('club content only: ranked order, no gossip, no more', () => {
    const r = mix({ club: { items: ranked('c', 5), more: false } });
    expect(r.items.map((i) => i.item)).toEqual(['c0', 'c1', 'c2', 'c3', 'c4']);
    expect(r.hasMore).toBe(false);
  });

  it('one gossip after every ratio − 1 others (ratio cap)', () => {
    const r = mix({
      club: { items: ranked('c', 30), more: false },
      gossip: { items: ranked('g', 10), more: false },
      limit: 16,
    });
    expect(sources(r)).toBe('cccgcccgcccgcccg');
    const gossipShare = r.items.filter((i) => i.source === 'gossip').length / r.items.length;
    expect(gossipShare).toBeLessThanOrEqual(1 / 4);
  });

  it('never more than 2 gossip in a row, even with ratio 1', () => {
    const r = mix({
      club: { items: ranked('c', 10), more: false },
      gossip: { items: ranked('g', 20), more: false },
      ratio: 1,
    });
    expect(sources(r)).not.toMatch(/ggg/);
  });

  it('gossip never fills a page alone: the feed ends when club content and events do', () => {
    const r = mix({
      club: { items: ranked('c', 3), more: false },
      gossip: { items: ranked('g', 10), more: true },
    });
    expect(sources(r)).toBe('cccg');
    expect(r.hasMore).toBe(false);
    expect(mix({ gossip: { items: ranked('g', 5), more: false } }).items).toEqual([]);
  });

  it('student events are capped per page while club content remains, then fill', () => {
    const r = mix({
      club: { items: ranked('c', 4, 100), more: false },
      event: { items: ranked('e', 6, 1_000_000), more: false },
      limit: 10,
    });
    expect(sources(r)).toBe('eeccccee'.slice(0, 2) + 'cccc' + 'eeee');
  });

  it('a higher-scoring event comes before club posts (merged by score)', () => {
    const r = mix({
      club: { items: ranked('c', 3, 500), more: false },
      event: { items: [{ item: 'e0', key: 600, id: uuid(9) }], more: false },
    });
    expect(r.items[0]?.item).toBe('e0');
  });

  it('counters carry across pages (stable cursor semantics)', () => {
    const club = ranked('c', 40);
    const gossip = ranked('g', 20);
    const one = mix({
      club: { items: club, more: false },
      gossip: { items: gossip, more: false },
      limit: 10,
    });
    const two = mix({
      club: { items: club.slice(one.used.club), more: false },
      gossip: { items: gossip.slice(one.used.gossip), more: false },
      limit: 10,
      since: one.since,
      run: one.run,
    });
    const all = mix({
      club: { items: club, more: false },
      gossip: { items: gossip, more: false },
      limit: 20,
    });
    expect([...one.items, ...two.items].map((i) => i.item)).toEqual(all.items.map((i) => i.item));
  });
});

describe('the cursor', () => {
  const cursor = /** @type {const} */ ({
    tab: 'f',
    asOf: Date.UTC(2027, 0, 6, 6, 30, 0),
    club: { key: 734_221, id: uuid(7) },
    event: 'end',
    gossip: null,
    since: 3,
    run: 1,
  });

  it('round-trips and stays compact', () => {
    const raw = encodeCursor(cursor);
    expect(raw.length).toBeLessThanOrEqual(140);
    expect(raw).toMatch(/^[0-9a-z_]+$/);
    expect(decodeCursor(raw, 'f')).toEqual(cursor);
  });

  it('refuses a cursor from another tab or a tampered one', () => {
    const raw = encodeCursor(cursor);
    expect(decodeCursor(raw, 'c')).toBeUndefined();
    expect(decodeCursor(`${raw}_x`, 'f')).toBeUndefined();
    expect(decodeCursor(raw.replace(/_3_1$/, '_3_9'), 'f')).toBeUndefined();
    expect(decodeCursor('garbage', 'f')).toBeUndefined();
    expect(decodeCursor(undefined, 'f')).toBeNull();
  });
});

describe('India-time windows', () => {
  it('today and this weekend on a Wednesday', () => {
    const w = istWindows(asOf);
    expect(w.todayStart.toISOString()).toBe('2027-01-05T18:30:00.000Z');
    expect(w.todayEnd.toISOString()).toBe('2027-01-06T18:30:00.000Z');
    expect(w.weekendStart.toISOString()).toBe('2027-01-08T18:30:00.000Z');
    expect(w.weekendEnd.toISOString()).toBe('2027-01-10T18:30:00.000Z');
  });

  it('on a Sunday the weekend is the rest of today', () => {
    const sunday = new Date('2027-01-10T10:00:00Z');
    const w = istWindows(sunday);
    expect(w.weekendStart).toEqual(sunday);
    expect(w.weekendEnd.toISOString()).toBe('2027-01-10T18:30:00.000Z');
  });
});
