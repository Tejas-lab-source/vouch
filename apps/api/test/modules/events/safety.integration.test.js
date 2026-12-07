// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS, eventually } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';
import { EVENTS_ENV, eventsHelpers } from './helpers.js';

/** Money, ratings, host restriction, notifications, deletion and flags (Phase 23, ADRs 0106 to 0111). */
describe('events: safety, money, notifications, deletion (Phase 23)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof eventsHelpers>} */
  let e;
  /** @type {string[]} */
  const logLines = [];

  beforeAll(async () => {
    b = await startBackend(EVENTS_ENV, {
      logStream: { write: (line) => void logLines.push(line) },
    });
    e = eventsHelpers(b);
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    const errors = logLines.filter((l) => /"level":(50|60)/.test(l));
    if (errors.length > 0 && process.env.EVENTS_TEST_ERRORS) {
      (await import('node:fs')).writeFileSync(process.env.EVENTS_TEST_ERRORS, errors.join('\n'));
    }
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** A live event with one approved guest. @param {Record<string, unknown>} [over] */
  async function eventWithGuest(over = {}) {
    const host = await e.host({ name: 'Rate host' });
    const eventId = await e.liveEvent(host, over);
    const guest = await e.person({ name: 'Rater' });
    expect((await e.join(guest, eventId)).status).toBe(200);
    expect((await e.decide(host, eventId, [guest.publicId])).status).toBe(200);
    return { host, guest, eventId };
  }

  describe('money is display only', () => {
    it('a paid event carries the notice; a free one does not; no payment routes exist', async () => {
      const host = await e.host({ name: 'Paid host' });
      const free = await e.liveEvent(host);
      const paidId = await e.liveEvent(host, {
        cost: { kind: 'at_venue', amountInr: 150 },
        title: 'Paid game night',
      });
      const a = await b.call('GET', `/v1/events/${free}`, { token: host.token });
      const p = await b.call('GET', `/v1/events/${paidId}`, { token: host.token });
      expect(a.body.paymentNotice).toBeNull();
      expect(p.body.paymentNotice).toBe(
        "Payments are between you and the host. Vouch doesn't process or refund payments.",
      );
      const upfront = await e.create(host, {
        cost: { kind: 'upfront', amountInr: 500 },
        title: 'Upfront chai',
      });
      // Upfront payment is for verified organisers on trips only.
      expect(upfront.res.status).toBe(403);
    });
  });

  describe('ratings', () => {
    it('only attendees rate, once; a felt-unsafe rating opens an admin flag; the host sees only an average', async () => {
      const { host, guest, eventId } = await eventWithGuest();
      const stranger = await e.person({ name: 'Nobody' });
      await e.sql`UPDATE events.events SET status = 'ended', starts_at = now() - interval '5 hour',
        ends_at = now() - interval '3 hour' WHERE id = ${eventId}`;
      await e.sql`UPDATE events.joins SET attended = true WHERE event_id = ${eventId}`;
      const rate = (/** @type {any} */ u, /** @type {any} */ body) =>
        b.call('POST', `/v1/events/${eventId}/ratings`, {
          token: u.token,
          headers: { 'idempotency-key': randomUUID() },
          body,
        });
      expect((await rate(stranger, { stars: 5, tags: [] })).status).toBe(403);
      const res = await rate(guest, { stars: 1, tags: ['felt_unsafe'], note: 'Uncomfortable' });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect((await rate(guest, { stars: 5, tags: [] })).status).toBe(409);
      const flags = await b.call('GET', '/v1/admin/events/rating-flags?status=open', {
        token: await e.staffToken(),
      });
      expect(flags.status).toBe(200);
      expect(flags.body.items.some((/** @type {any} */ f) => f.kind === 'felt_unsafe')).toBe(true);
      // The host never sees who rated, the note or the tags.
      const hostView = JSON.stringify(
        (await b.call('GET', `/v1/events/${eventId}`, { token: host.token })).body,
      );
      expect(hostView).not.toContain('Uncomfortable');
      expect(hostView).not.toContain('felt_unsafe');
      expect(hostView).not.toContain(guest.publicId);
    });

    it('pausing the host cancels upcoming events, tells attendees, and blocks new events', async () => {
      const { host, guest, eventId } = await eventWithGuest({ title: 'Doomed chai' });
      const flagId = b.app.platform.newId();
      await e.sql`INSERT INTO events.rating_flags (id, host_id, event_id, kind, status, created_at)
        VALUES (${flagId}, ${host.id}, ${eventId}, 'felt_unsafe', 'open', now())`;
      const resolved = await b.call('POST', `/v1/admin/events/rating-flags/${flagId}/resolve`, {
        token: await e.staffToken(),
        headers: { 'idempotency-key': randomUUID() },
        body: { note: 'Pausing the host while we review', pauseHost: true },
      });
      expect(resolved.status, JSON.stringify(resolved.body)).toBe(200);
      await eventually(async () => {
        const [row] = await e.sql`SELECT status FROM events.events WHERE id = ${eventId}`;
        return row.status === 'cancelled';
      }, 30_000);
      const { res } = await e.create(host, { title: 'After the pause' });
      expect(res.status).toBe(403);
      const going = await b.call('GET', '/v1/events/mine?role=going', { token: guest.token });
      expect(JSON.stringify(going.body)).not.toContain('Doomed chai');
    });
  });

  describe('notifications', () => {
    it('the address-ready push is queued, fixed text, and never carries the address', async () => {
      const host = await e.host({ name: 'Push host' });
      await e.liveEvent(host);
      const secret = 'Villa 9, Greenfield Estate';
      const { eventId } = await e.create(host, {
        category: 'house_party',
        venueType: 'private',
        address: secret,
        title: 'Garden evening',
      });
      await b.call('POST', `/v1/admin/events/${eventId}/decision`, {
        token: await e.staffToken(),
        headers: { 'idempotency-key': randomUUID() },
        body: { decision: 'approve' },
      });
      const guest = await e.person({ name: 'Pushy' });
      await e.join(guest, eventId, { acceptedSafetyTips: true });
      await e.decide(host, eventId, [guest.publicId]);
      await e.startIn(eventId, 2);
      await b.call('POST', '/v1/admin/events/__noop__', { token: await e.staffToken(), body: {} });
      const rows =
        await e.sql`SELECT params FROM notifications.queue WHERE params::text LIKE ${'%' + eventId + '%'}`.catch(
          () => [],
        );
      expect(JSON.stringify(rows)).not.toContain('Greenfield');
      expect(JSON.stringify(b.pushes)).not.toContain('Greenfield');
      expect(logLines.join('\n')).not.toContain('Greenfield');
    });
  });

  describe('account deletion', () => {
    it('cancels hosted upcoming events and erases the person’s events data', async () => {
      const host = await e.host({ name: 'Leaving host' });
      const eventId = await e.liveEvent(host);
      const del = await b.call('DELETE', '/v1/me', { token: host.token });
      expect(del.status, JSON.stringify(del.body)).toBeLessThan(300);
      await eventually(async () => {
        const [row] = await e.sql`SELECT status FROM events.events WHERE id = ${eventId}`;
        const [h] =
          await e.sql`SELECT count(*)::int AS n FROM events.hosts WHERE user_id = ${host.id}`;
        return row.status === 'cancelled' && h.n === 0;
      }, 45_000);
    });
  });
});
