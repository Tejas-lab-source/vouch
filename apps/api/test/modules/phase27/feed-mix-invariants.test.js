// @ts-check
import { describe, expect, it } from 'vitest';
import { mixPage } from '../../../src/modules/clubs/domain/feed-mix.js';

/**
 * Phase 27, Stage 8: feed v2 mixing invariants over many seeded random inputs (ADR 0122). The
 * example tests in phase25/feed-mix.test.js fix the exact layouts; these check the rules hold for
 * any mix of sources, sizes, ratios and caps, and that paging never reorders club content and
 * gossip (the student-event cap is per page by design).
 */

/** A small deterministic generator (mulberry32). @param {number} seed */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Items already in key-descending order. @param {() => number} r @param {string} p @param {number} n */
const source = (r, p, n) => {
  const keys = Array.from({ length: n }, () => Math.floor(r() * 1_000_000)).sort((x, y) => y - x);
  return keys.map((key, i) => ({
    item: `${p}${i}`,
    key,
    id: `${p}-${String(i).padStart(4, '0')}`,
  }));
};

/** Pages through every source to the end, as the API does with its cursor. */
function pageThrough(/** @type {any} */ all, /** @type {any} */ cfg, /** @type {number} */ limit) {
  const used = { club: 0, event: 0, gossip: 0 };
  let since = 0;
  let run = 0;
  /** @type {any[]} */
  const out = [];
  for (let guard = 0; guard < 1000; guard += 1) {
    const page = mixPage({
      club: { items: all.club.slice(used.club), more: false },
      event: { items: all.event.slice(used.event), more: false },
      gossip: { items: all.gossip.slice(used.gossip), more: false },
      ...cfg,
      limit,
      since,
      run,
    });
    expect(page.items.length).toBeLessThanOrEqual(limit);
    out.push(...page.items);
    used.club += page.used.club;
    used.event += page.used.event;
    used.gossip += page.used.gossip;
    ({ since, run } = page);
    if (!page.hasMore || page.items.length === 0) break;
  }
  return out;
}

describe('feed v2 mixing invariants (Phase 27)', () => {
  it('holds the mixing rules for 400 random inputs; paging never reorders club content and gossip', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const r = rng(seed);
      const all = {
        club: source(r, 'c', Math.floor(r() * 40)),
        event: source(r, 'e', Math.floor(r() * 15)),
        gossip: source(r, 'g', Math.floor(r() * 30)),
      };
      const cfg = { ratio: 1 + Math.floor(r() * 6), eventsCap: Math.floor(r() * 4) };
      const items = pageThrough(all, cfg, 1000);
      const ctx = JSON.stringify({ seed, cfg });

      // Nothing is shown twice, and each source keeps its own order.
      expect(new Set(items.map((i) => i.id)).size, ctx).toBe(items.length);
      for (const s of ['club', 'event', 'gossip']) {
        const ids = items.filter((i) => i.source === s).map((i) => i.id);
        expect(ids, ctx).toEqual([...ids].sort());
      }
      // All club content and events are shown; gossip never runs three in a row and never
      // appears more often than one in `ratio` (after the first `ratio − 1` others).
      expect(items.filter((i) => i.source !== 'gossip').length, ctx).toBe(
        all.club.length + all.event.length,
      );
      const layout = items.map((i) => i.source[0]).join('');
      expect(layout, ctx).not.toMatch(/ggg/);
      if (cfg.ratio > 1) {
        const others = layout.split(/g+/);
        // Between two gossip runs there are at least ratio − 1 other items.
        for (const gap of others.slice(1, -1))
          expect(gap.length, ctx).toBeGreaterThanOrEqual(cfg.ratio - 1);
        expect(layout, ctx).not.toMatch(/gg/);
      }
      // Gossip never continues the feed alone: the last non-gossip item is followed by at most
      // one gossip run.
      expect(layout.replace(/[ce]+/g, '|').split('|').at(-1)?.length ?? 0, ctx).toBeLessThanOrEqual(
        cfg.ratio === 1 ? 2 : 1,
      );

      // Paging in small pages gives exactly the same feed. (The student-event cap is per page by
      // design, so this holds for club content and gossip; events are checked separately below.)
      const noEvents = { ...all, event: [] };
      const whole = pageThrough(noEvents, cfg, 1000);
      const small = pageThrough(noEvents, cfg, 1 + Math.floor(r() * 7));
      // Same order; the only allowed difference is the trailing gossip after the last club item,
      // which is shown only when it fits on that same page (gossip never continues the feed
      // alone). Finding F-S8-1 in the Phase 27 report; behaviour unchanged.
      const trim = (/** @type {any[]} */ xs) => {
        const lastOther = xs.findLastIndex((i) => i.source !== 'gossip');
        return xs.slice(0, lastOther + 1).map((i) => i.id);
      };
      expect(trim(small), ctx).toEqual(trim(whole));
      expect(whole.map((i) => i.id).slice(0, small.length), ctx).toEqual(small.map((i) => i.id));
    }
  });

  it('while club content remains, a page holds at most eventsCap student events', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const r = rng(seed * 7919);
      const eventsCap = Math.floor(r() * 4);
      const page = mixPage({
        club: { items: source(r, 'c', 5), more: true },
        event: { items: source(r, 'e', 10), more: false },
        gossip: { items: [], more: false },
        limit: 3 + Math.floor(r() * 12),
        ratio: 4,
        eventsCap,
        since: 0,
        run: 0,
      });
      expect(page.items.filter((i) => i.source === 'event').length).toBeLessThanOrEqual(eventsCap);
      expect(page.hasMore).toBe(true);
    }
  });
});
