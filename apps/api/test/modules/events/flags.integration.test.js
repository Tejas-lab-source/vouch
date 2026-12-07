// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';
import { EVENTS_ENV, eventsHelpers } from './helpers.js';

const LOW = { categories: ['chai_meetup', 'badminton'] };

/** Every flag is off by default; high-risk categories exist only with their own flag (ADR 0104). */
describe('events: flags (Phase 23)', () => {
  describe('only events.v1 on', () => {
    /** @type {Awaited<ReturnType<typeof startBackend>>} */
    let b;
    /** @type {ReturnType<typeof eventsHelpers>} */
    let e;
    beforeAll(async () => {
      b = await startBackend({
        ...EVENTS_ENV,
        EVENTS_PRIVATE_VENUES_ENABLED: 'false',
        EVENTS_TRIPS_ENABLED: 'false',
      });
      e = eventsHelpers(b);
    }, HOOK_TIMEOUT_MS);
    afterAll(async () => {
      await b?.stop();
    }, HOOK_TIMEOUT_MS);

    it('high-risk categories are NOT_FOUND to create, absent from config and from lists', async () => {
      const host = await e.host({ name: 'Low only' }, LOW);
      await e.liveEvent(host);
      for (const category of ['house_party', 'farmhouse_party']) {
        const { res } = await e.create(host, { category, venueType: 'private' });
        expect(res.status, category).toBe(404);
      }
      const config = await b.call('GET', '/v1/events/config', { token: host.token });
      expect(config.status).toBe(200);
      const keys = JSON.stringify(config.body);
      expect(keys).not.toContain('house_party');
      expect(keys).not.toContain('farmhouse_party');
      expect(config.body.privateVenues).toBe(false);
      expect(config.body.trips).toBe(false);
    });

    it('an existing high-risk event cannot be seen or opened with its flag off', async () => {
      const host = await e.host({ name: 'Seed host' }, LOW);
      await e.liveEvent(host);
      const id = await e.liveEvent(host, { title: 'Seeded party' });
      // Make it a high-risk event the way an earlier, flag-on period would have left it.
      await e.sql`UPDATE events.events SET category = 'house_party', tier = 'private_venue',
        venue_type = 'private', public_address = NULL, address_sealed = ${Buffer.from([0])} WHERE id = ${id}`;
      const other = await e.person({ name: 'Looker' });
      expect((await b.call('GET', `/v1/events/${id}`, { token: other.token })).status).toBe(404);
      expect((await e.join(other, id, { acceptedSafetyTips: true })).status).toBe(404);
      expect(
        JSON.stringify((await b.call('GET', '/v1/events', { token: other.token })).body),
      ).not.toContain('Seeded party');
    });
  });

  describe('everything off (the shipped defaults)', () => {
    /** @type {string[]} */
    const lines = [];
    /** @type {Awaited<ReturnType<typeof startBackend>>} */
    let b;
    /** @type {ReturnType<typeof eventsHelpers>} */
    let e;
    beforeAll(async () => {
      b = await startBackend(
        {
          ...EVENTS_ENV,
          EVENTS_ENABLED: 'false',
          EVENTS_PRIVATE_VENUES_ENABLED: 'false',
          EVENTS_TRIPS_ENABLED: 'false',
        },
        { logStream: { write: (line) => void lines.push(line) } },
      );
      e = eventsHelpers(b);
    }, HOOK_TIMEOUT_MS);
    afterAll(async () => {
      await b?.stop();
    }, HOOK_TIMEOUT_MS);

    it('every user endpoint answers FEATURE_DISABLED and /v1/config shows the flags off', async () => {
      const user = await e.person({ name: 'Off' });
      for (const [method, path] of [
        ['GET', '/v1/events'],
        ['GET', '/v1/events/mine?role=going'],
        ['GET', '/v1/events/config'],
        ['GET', '/v1/me/event-settings'],
      ]) {
        const res = await b.call(method, path, { token: user.token });
        if (res.status === 500 && process.env.EVENTS_TEST_ERRORS)
          (await import('node:fs')).writeFileSync(process.env.EVENTS_TEST_ERRORS, lines.join('\n'));
        expect(res.status, path).toBe(403);
        expect(res.body.error.code, path).toBe('FEATURE_DISABLED');
      }
      const me = await b.call('GET', '/v1/me/host', { token: user.token });
      expect(me.status).toBe(200);
      expect(me.body.enabled).toBe(false);
      const cfg = await b.call('GET', '/v1/config', { token: user.token });
      expect(cfg.body.flags['events.v1']).toBe(false);
      expect(cfg.body.flags['events.private_venues']).toBe(false);
      expect(cfg.body.flags['events.trips']).toBe(false);
    });
  });
});
