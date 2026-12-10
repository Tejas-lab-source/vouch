// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { jpegWithGps } from '../media/images.js';
import { startBackend, WAIT_MS } from '../phase10/harness.js';
import { EVENTS_ENV, eventsHelpers } from './helpers.js';

/**
 * Phase 23 follow-up: event covers go through the media photo check before an event can go live
 * (fail closed), and an organiser document is stored sealed in private storage, shown only to
 * staff (each view logged and audited) and deleted after the decision.
 */
describe('events: covers and organiser documents (Phase 23 follow-up)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof eventsHelpers>} */
  let e;

  beforeAll(async () => {
    b = await startBackend({ ...EVENTS_ENV, EVENTS_PROBATION_EVENTS: '0' });
    e = eventsHelpers(b);
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    b.moderation.verdict = 'approve';
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /**
   * Creates, uploads and confirms an event upload through the public routes.
   * @param {{ token: string }} user @param {'event_cover' | 'event_organiser_doc'} purpose
   * @param {Buffer} bytes
   */
  async function upload(user, purpose, bytes) {
    const created = await b.call('POST', '/v1/events/uploads', {
      token: user.token,
      body: { purpose, file: { contentType: 'image/jpeg', sizeBytes: bytes.length } },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const put = await fetch(created.body.url, {
      method: 'PUT',
      headers: created.body.headers,
      body: bytes,
    });
    expect(put.status).toBe(200);
    const confirmed = await b.call('POST', `/v1/media/uploads/${created.body.uploadId}/confirm`, {
      token: user.token,
      body: {},
    });
    expect(confirmed.status).toBe(202);
    return /** @type {string} */ (created.body.uploadId);
  }

  /** @param {string} eventId */
  const statusOf = async (eventId) => {
    const [row] = await e.sql`SELECT status, after_cover, cover_upload_id, cover_key400,
        review_note FROM events.events WHERE id = ${eventId}`;
    return row;
  };

  describe('covers', () => {
    it('only a host may upload a cover', async () => {
      const user = await e.person({ name: 'Nohost' });
      const res = await b.call('POST', '/v1/events/uploads', {
        token: user.token,
        body: { purpose: 'event_cover', file: { contentType: 'image/jpeg', sizeBytes: 1000 } },
      });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('EVENT_HOST_REQUIRED');
    });

    it('an event with a cover waits for the photo check, then goes live with the cover', async () => {
      const host = await e.host({ name: 'Coverhost' });
      b.moderation.verdict = 'review';
      const cover = await upload(
        host,
        'event_cover',
        await jpegWithGps({ width: 900, height: 600 }),
      );
      await b.uploadReaches(cover, 'in_review');
      const { eventId, res } = await e.create(host, { coverUploadId: cover });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      // Held: never live, never in the list, no cover shown.
      expect(res.body.status).toBe('pending_moderation');
      expect(res.body.coverUrl).toBeNull();
      expect(res.body.reviewNote).toBe('Waiting for the cover image check.');
      const viewer = await e.person({ name: 'Viewer' });
      const list = await b.call('GET', '/v1/events', { token: viewer.token });
      expect(list.body.items.map((/** @type {any} */ i) => i.eventId)).not.toContain(eventId);
      // A moderator approves the photo: the event goes live with the checked cover.
      const media = /** @type {any} */ (b.app.boot.apis.get('media'));
      await media.resolveReview(cover, 'approve');
      const live = await eventually(async () => {
        const row = await statusOf(eventId);
        return row.status === 'live' ? row : null;
      }, WAIT_MS);
      expect(live.cover_key400).toMatch(/^events\//);
      expect(live.after_cover).toBeNull();
      expect(live.review_note).toBeNull();
      const detail = await b.call('GET', `/v1/events/${eventId}`, { token: viewer.token });
      expect(detail.body.coverUrl).toContain(live.cover_key400);
      expect(detail.body.coverUrl).not.toContain(host.id);
      b.moderation.verdict = 'approve';
    });

    it('a rejected cover sends the event back to the host and it never goes live', async () => {
      const host = await e.host({ name: 'Rejecthost' });
      b.moderation.verdict = 'review';
      const cover = await upload(
        host,
        'event_cover',
        await jpegWithGps({ width: 700, height: 500 }),
      );
      await b.uploadReaches(cover, 'in_review');
      const { eventId, res } = await e.create(host, { coverUploadId: cover });
      expect(res.body.status).toBe('pending_moderation');
      const media = /** @type {any} */ (b.app.boot.apis.get('media'));
      await media.resolveReview(cover, 'reject');
      const back = await eventually(async () => {
        const row = await statusOf(eventId);
        return row.status === 'changes_requested' ? row : null;
      }, WAIT_MS);
      expect(back.cover_upload_id).toBeNull();
      expect(back.cover_key400).toBeNull();
      expect(back.review_note).toBe('The cover image was not accepted. Choose another one.');
      // The refused upload cannot be used again.
      const again = await e.create(host, { coverUploadId: cover });
      expect(again.res.status).toBe(400);
      b.moderation.verdict = 'approve';
    });

    it('a cover that fails processing is refused (fail closed)', async () => {
      const host = await e.host({ name: 'Brokenhost' });
      const cover = await upload(host, 'event_cover', Buffer.from('not an image at all, honestly'));
      await b.uploadReaches(cover, 'rejected');
      const { res } = await e.create(host, { coverUploadId: cover });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    });

    it('a cover checked before the event is attached at once; someone else’s upload is refused', async () => {
      const host = await e.host({ name: 'Quickhost' });
      const cover = await upload(
        host,
        'event_cover',
        await jpegWithGps({ width: 640, height: 480 }),
      );
      await b.uploadReaches(cover, 'approved');
      // The consumer records the check; wait for it so the create sees it.
      await eventually(async () => {
        const [row] =
          await e.sql`SELECT status FROM events.cover_images WHERE upload_id = ${cover}`;
        return row?.status === 'approved' ? row : null;
      }, WAIT_MS);
      const other = await e.host({ name: 'Otherhost' });
      const stolen = await e.create(other, { coverUploadId: cover });
      expect(stolen.res.status).toBe(400);
      const { eventId, res } = await e.create(host, { coverUploadId: cover });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.status).toBe('live');
      expect(res.body.coverUrl).toMatch(/events\//);
      // Removing the cover on edit releases the upload.
      const edit = await b.call('PATCH', `/v1/events/${eventId}`, {
        token: host.token,
        headers: { 'idempotency-key': randomUUID() },
        body: { event: await e.input({ coverUploadId: null }) },
      });
      expect(edit.status, JSON.stringify(edit.body)).toBe(200);
      expect(edit.body.coverUrl).toBeNull();
      await eventually(async () => {
        const rows = await b.infra.admin`SELECT 1 FROM media.uploads WHERE id = ${cover}`;
        return rows.length === 0 ? true : null;
      }, WAIT_MS);
    });

    it('an unconfirmed cover upload is refused', async () => {
      const host = await e.host({ name: 'Slowhost' });
      const created = await b.call('POST', '/v1/events/uploads', {
        token: host.token,
        body: { purpose: 'event_cover', file: { contentType: 'image/jpeg', sizeBytes: 1000 } },
      });
      const { res } = await e.create(host, { coverUploadId: created.body.uploadId });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('UPLOAD_NOT_UPLOADED');
    });
  });

  describe('organiser documents', () => {
    it('is sealed in private storage, viewable only by staff with a log entry, and deleted after the decision', async () => {
      const user = await e.person({ name: 'Organiser' });
      const bytes = await jpegWithGps({ width: 640, height: 480 });
      const doc = await upload(user, 'event_organiser_doc', bytes);
      // Private: never processed.
      const [raw] = await b.infra
        .admin`SELECT status, raw_key FROM media.uploads WHERE id = ${doc}`;
      expect(raw).toEqual({ status: 'uploaded', raw_key: `verification/event-organiser/${doc}` });
      const applied = await e.apply(user, {
        hostType: 'verified_organiser',
        categories: ['chai_meetup'],
        organisation: {
          name: 'Pune Treks',
          contact: 'treks@example.com',
          documentUploadId: doc,
        },
      });
      expect(applied.status, JSON.stringify(applied.body)).toBe(200);
      const id = applied.body.applicationId;
      // The raw upload is gone; the stored copy is sealed (not the original bytes).
      expect(await b.storage.head(`verification/event-organiser/${doc}`)).toBeNull();
      const [app] = await e.sql`SELECT document_key FROM events.host_applications WHERE id = ${id}`;
      expect(app.document_key).toBe(`verification/event-organiser/${id}.enc`);
      const stored = await b.storage.read(app.document_key, 20 * 1024 * 1024);
      expect(stored.includes(bytes.subarray(0, 64))).toBe(false);

      // The queue says a document exists; the user route never returns it.
      const token = await e.staffToken();
      const queue = await b.call('GET', '/v1/admin/events/host-applications', { token });
      const row = queue.body.items.find((/** @type {any} */ i) => i.applicationId === id);
      expect(row.organisation.hasDocument).toBe(true);
      const mine = await b.call('GET', '/v1/me/host', { token: user.token });
      expect(JSON.stringify(mine.body)).not.toContain('base64');
      const userTry = await b.call('GET', `/v1/admin/events/host-applications/${id}/document`, {
        token: user.token,
      });
      expect(userTry.status).toBe(401);

      // Staff see it; the view is logged and audited.
      const view = await b.call('GET', `/v1/admin/events/host-applications/${id}/document`, {
        token,
      });
      expect(view.status, JSON.stringify(view.body)).toBe(200);
      expect(view.body.document.contentType).toBe('image/jpeg');
      expect(Buffer.from(view.body.document.base64, 'base64').equals(bytes)).toBe(true);
      const logged = await b.infra.admin`SELECT purpose, data_kind FROM platform.pii_access_log
        WHERE reference = ${id}`;
      expect(logged).toEqual([
        { purpose: 'event_host_review', data_kind: 'event.organiser_document' },
      ]);
      // Audit entries arrive through the outbox, a moment after the view commits.
      const audit = await eventually(async () => {
        const rows = await b.infra.admin`SELECT action FROM admin.audit_log
          WHERE target_id = ${id} AND action = 'events.host_application.document_viewed'`;
        return rows.length > 0 ? rows : null;
      }, WAIT_MS);
      expect(audit).toHaveLength(1);

      // A final decision schedules deletion; the sweep deletes it once due.
      await e.decideApplication(id, { decision: 'decline', reason: 'Not a registered body.' });
      const [due] = await e.sql`SELECT purge_document_after FROM events.host_applications
        WHERE id = ${id}`;
      expect(due.purge_document_after).not.toBeNull();
      await e.sql`UPDATE events.host_applications SET purge_document_after = now() - interval '1 minute'
        WHERE id = ${id}`;
      const tick = /** @type {any} */ (b.app).boot.jobs.find(
        (/** @type {any} */ j) => j.name === 'events.tick',
      );
      await tick.handler();
      const [gone] =
        await e.sql`SELECT document_key FROM events.host_applications WHERE id = ${id}`;
      expect(gone.document_key).toBeNull();
      expect(await b.storage.head(`verification/event-organiser/${id}.enc`)).toBeNull();
    });

    it('a student host cannot attach a document', async () => {
      const user = await e.person({ name: 'Studenthost' });
      const doc = await upload(
        user,
        'event_organiser_doc',
        await jpegWithGps({ width: 300, height: 300 }),
      );
      const res = await e.apply(user, {
        organisation: undefined,
        hostType: 'student_host',
      });
      expect(res.status).toBe(200);
      // The unused upload is still private and unprocessed.
      const [raw] = await b.infra.admin`SELECT status FROM media.uploads WHERE id = ${doc}`;
      expect(raw.status).toBe('uploaded');
    });
  });
});
