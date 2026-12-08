// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';
import { EVENTS_ENV, eventsHelpers } from './helpers.js';

/** Host application, approval routing, joining and the private address (Phase 23, ADRs 0103 to 0110). */
describe('events: core flow (Phase 23)', () => {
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
    // Server errors are logged without messages on these routes (privacy); show their stacks.
    const errors = logLines.filter((l) => /"level":(50|60)/.test(l));
    if (errors.length > 0 && process.env.EVENTS_TEST_ERRORS) {
      (await import('node:fs')).writeFileSync(process.env.EVENTS_TEST_ERRORS, errors.join('\n'));
    }
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  describe('becoming a host', () => {
    it('a person without a verified phone is told what is missing', async () => {
      const user = await b.signUp();
      await b.completeProfile(user, { name: 'Nophone' });
      const res = await e.apply(user);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EVENT_HOST_INELIGIBLE');
    });

    it('an eligible person applies, the agreement version is stored, and staff approve', async () => {
      const user = await e.person({ name: 'Hosty' });
      const applied = await e.apply(user);
      expect(applied.status, JSON.stringify(applied.body)).toBe(200);
      expect(applied.body.status).toBe('pending');
      const [row] =
        await e.sql`SELECT agreement_version FROM events.host_applications WHERE user_id = ${user.id}`;
      expect(row.agreement_version).toBe('2026-12-draft');
      const decided = await e.decideApplication(applied.body.applicationId, {
        decision: 'approve',
      });
      expect(decided.status, JSON.stringify(decided.body)).toBe(200);
      const me = await b.call('GET', '/v1/me/host', { token: user.token });
      expect(me.body.host?.hostType ?? me.body.hostType).toBeTruthy();
    });

    it('a wrong agreement version is refused', async () => {
      const user = await e.person();
      const res = await e.apply(user, { agreementVersion: 'old' });
      expect([400, 409]).toContain(res.status);
    });
  });

  describe('approval routing', () => {
    it('the first event is held (probation); the next low-risk public event goes live', async () => {
      const host = await e.host({ name: 'Probie' });
      const first = await e.create(host);
      expect(first.res.status, JSON.stringify(first.res.body)).toBe(200);
      expect(first.res.body.status).toBe('pending_approval');
      const ok = await b.call('POST', `/v1/admin/events/${first.eventId}/decision`, {
        token: await e.staffToken(),
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: { decision: 'approve' },
      });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      const second = await e.create(host, { title: 'Second chai' });
      expect(second.res.body.status).toBe('live');
    });

    it('a high-risk category always waits for an admin, even for a host past probation', async () => {
      const host = await e.host({ name: 'Party host' });
      await e.liveEvent(host);
      const { res } = await e.create(host, {
        category: 'house_party',
        venueType: 'private',
        title: 'Rooftop house party',
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.status).toBe('pending_approval');
    });

    it('contact details, links and payment handles in the text are refused', async () => {
      const host = await e.host({ name: 'Spammer' });
      for (const description of [
        'Call me on 9876543210 to join',
        'Pay me@okaxis to reserve a seat',
        'Details at www.example.com',
        'Mail me at a@b.com',
      ]) {
        const { res } = await e.create(host, { description });
        expect(res.status, description).toBe(422);
        expect(res.body.error.code).toBe('EVENT_TEXT_REJECTED');
      }
    });

    it('alcohol needs a minimum age (the contract refuses it)', async () => {
      const host = await e.host({ name: 'Bar' });
      const { res } = await e.create(host, { alcohol: true, minAge: null });
      expect(res.status).toBe(400);
    });
  });

  describe('joining', () => {
    it('request, approve, capacity and waitlist', async () => {
      const host = await e.host({ name: 'Cap host' });
      const eventId = await e.liveEvent(host, { capacity: 2 });
      const [a, c, d] = [
        await e.person({ name: 'Ann' }),
        await e.person({ name: 'Cal' }),
        await e.person({ name: 'Dee' }),
      ];
      for (const u of [a, c, d]) {
        const res = await e.join(u, eventId);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        expect(res.body.join).toBe('requested');
      }
      const approved = await e.decide(host, eventId, [a.publicId, c.publicId, d.publicId]);
      expect(approved.status, JSON.stringify(approved.body)).toBe(200);
      const detail = await b.call('GET', `/v1/events/${eventId}`, { token: a.token });
      expect(detail.body.goingCount).toBe(2);
      const mine = await b.call('GET', `/v1/events/${eventId}`, { token: d.token });
      expect(mine.body.join).toBe('waitlisted');
    });

    it('women-only events do not exist for men; blocks hide the event both ways', async () => {
      const host = await e.host({ name: 'Wom host', gender: 0 });
      const eventId = await e.liveEvent(host, { womenOnly: true });
      const man = await e.person({ name: 'Mani', gender: 1 });
      const res = await e.join(man, eventId);
      expect(res.status).toBe(404);
      const woman = await e.person({ name: 'Wanda', gender: 0 });
      expect((await b.call('GET', `/v1/events/${eventId}`, { token: woman.token })).status).toBe(
        200,
      );
      const blocked = await b.call('POST', '/v1/blocks', {
        token: woman.token,
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: { targetId: host.publicId },
      });
      expect([200, 204]).toContain(blocked.status);
      expect((await b.call('GET', `/v1/events/${eventId}`, { token: woman.token })).status).toBe(
        404,
      );
    });
  });

  describe('private address', () => {
    it('is sealed, never in any public response, and revealed only in the window to approved attendees', async () => {
      const host = await e.host({ name: 'House host' });
      await e.liveEvent(host);
      const secret = 'Flat 4B, Moonlight Apartments, Lane 7';
      const { eventId, res } = await e.create(host, {
        category: 'house_party',
        venueType: 'private',
        address: secret,
        title: 'Terrace evening',
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const ok = await b.call('POST', `/v1/admin/events/${eventId}/decision`, {
        token: await e.staffToken(),
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: { decision: 'approve' },
      });
      expect(ok.status).toBe(200);

      const guest = await e.person({ name: 'Guest' });
      const stranger = await e.person({ name: 'Stranger' });
      expect((await e.join(guest, eventId, { acceptedSafetyTips: true })).status).toBe(200);
      await e.decide(host, eventId, [guest.publicId]);

      // Every public shape: detail, list, mine, as host, guest and stranger.
      const bodies = [];
      for (const u of [host, guest, stranger]) {
        bodies.push((await b.call('GET', `/v1/events/${eventId}`, { token: u.token })).body);
        bodies.push((await b.call('GET', '/v1/events', { token: u.token })).body);
        bodies.push((await b.call('GET', '/v1/events/mine', { token: u.token })).body);
      }
      expect(JSON.stringify(bodies)).not.toContain('Moonlight');
      expect(
        (
          await e.sql`SELECT address_sealed FROM events.events WHERE id = ${eventId}`
        )[0].address_sealed.toString('utf8'),
      ).not.toContain('Moonlight');

      // Too early: not available, with the time it opens.
      const early = await e.address(guest, eventId);
      expect(early.status).toBe(409);
      expect(early.body.error.code).toBe('ADDRESS_NOT_AVAILABLE');
      expect(JSON.stringify(early.body)).not.toContain('Moonlight');

      // Inside the window: host and approved guest see it; a stranger does not.
      await e.startIn(eventId, 2);
      const seen = await e.address(guest, eventId);
      expect(seen.status, JSON.stringify(seen.body)).toBe(200);
      expect(seen.body.address).toBe(secret);
      expect((await e.address(host, eventId)).body.address).toBe(secret);
      expect((await e.address(stranger, eventId)).status).toBe(403);
      const access =
        await e.sql`SELECT count(*)::int AS n FROM events.address_access_log WHERE event_id = ${eventId}`;
      expect(access[0].n).toBe(2);

      // The address never reached a log line.
      expect(logLines.join('\n')).not.toContain('Moonlight');
    });
  });
});
