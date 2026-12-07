// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';
import { EVENTS_ENV, eventsHelpers } from './helpers.js';

/** Event cards in the club feed, the Events tab filters and the feed hide setting (ADR 0112). */
describe('events: feed and discovery (Phase 23)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof eventsHelpers>} */
  let e;

  beforeAll(async () => {
    b = await startBackend({ ...EVENTS_ENV, CLUB_FEED_ENABLED: 'true', EVENTS_FEED_PER_PAGE: '2' });
    e = eventsHelpers(b);
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  it('the feed carries at most two event cards, never an address, and honours the hide setting', async () => {
    const host = await e.host({ name: 'Feed host' }, { categories: ['chai_meetup'] });
    for (const title of ['Chai one', 'Chai two', 'Chai three']) await e.liveEvent(host, { title });
    const viewer = await e.person({ name: 'Scroller' });
    const feed = await b.call('GET', '/v1/feed', { token: viewer.token });
    expect(feed.status, JSON.stringify(feed.body)).toBe(200);
    expect(feed.body.events.length).toBe(2);
    expect(feed.body.events[0].kind).toBe('event');
    expect(JSON.stringify(feed.body.events)).not.toMatch(/FC Road|address/i);
    // Hidden: no cards.
    const saved = await b.call('PUT', '/v1/me/event-settings', {
      token: viewer.token,
      body: { hideFromFeed: true, trustedContact: null },
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const again = await b.call('GET', '/v1/feed', { token: viewer.token });
    expect(again.body.events ?? []).toEqual([]);
    // The host never sees their own event as a feed card.
    const own = await b.call('GET', '/v1/feed', { token: host.token });
    expect(own.body.events ?? []).toEqual([]);
  });

  it('the Events tab lists live events with filters; a blocked host disappears', async () => {
    const host = await e.host({ name: 'Tab host' }, { categories: ['chai_meetup', 'badminton'] });
    await e.liveEvent(host, { title: 'Morning badminton', category: 'badminton' });
    const paid = await e.liveEvent(host, {
      title: 'Paid cricket',
      category: 'badminton',
      cost: { kind: 'at_venue', amountInr: 100 },
    });
    const viewer = await e.person({ name: 'Browser' });
    const all = await b.call('GET', '/v1/events?category=badminton', { token: viewer.token });
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(all.body.items.map((/** @type {any} */ c) => c.title)).toEqual(
      expect.arrayContaining(['Morning badminton', 'Paid cricket']),
    );
    const free = await b.call('GET', '/v1/events?category=badminton&cost=free', {
      token: viewer.token,
    });
    expect(free.body.items.map((/** @type {any} */ c) => c.title)).not.toContain('Paid cricket');
    expect(paid).toBeTruthy();
    const blocked = await b.call('POST', '/v1/blocks', {
      token: viewer.token,
      headers: { 'idempotency-key': randomUUID() },
      body: { targetId: host.publicId },
    });
    expect(blocked.status).toBe(200);
    const after = await b.call('GET', '/v1/events?category=badminton', { token: viewer.token });
    expect(after.body.items).toEqual([]);
  });
});
