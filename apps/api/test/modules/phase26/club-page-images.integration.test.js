// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { png } from '../media/images.js';
import { COLLEGE_ID, startBackend, WAIT_MS } from '../phase10/harness.js';

const GUIDELINES = '2026-12-draft';

/**
 * Phase 26 follow-up: club admins change the logo and the cover. Both go through the club logo's
 * photo check; a cover has its own size cap (5 MB) and must be a wide banner (2:1 to 4:1, at
 * least 900 px wide). A new image is shown only once it passes; until then the page keeps the
 * old one (or the generated placeholder). Every club admin may do it; editors and others may not.
 */
describe('club logo and cover (Phase 26 follow-up)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {string} */
  let mod;
  /** @type {any} */
  let head;
  /** @type {any} */
  let coAdmin;
  /** @type {any} */
  let editor;
  /** @type {string} */
  let clubId;
  /** @type {string} */
  let mainCampus;

  /** @param {string} method @param {string} path @param {any} user @param {any} [body] */
  const call = (method, path, user, body) =>
    b.call(method, path, { token: user.token, ...(body ? { body } : {}) });

  /** A verified student with a named profile on the main campus. */
  async function student() {
    const user = await b.signUp();
    await b.completeProfile(user, { name: 'Asha Verma' });
    await b.activateProfile(user);
    await b.infra.admin`UPDATE identity.users SET campus_id = ${mainCampus} WHERE id = ${user.id}`;
    return user;
  }

  /**
   * Creates, uploads and confirms a page image.
   * @param {any} user @param {'club_logo' | 'club_cover'} purpose @param {Buffer} bytes
   */
  async function upload(user, purpose, bytes) {
    const created = await call('POST', `/v1/clubs/${clubId}/page-uploads`, user, {
      purpose,
      file: { contentType: 'image/png', sizeBytes: bytes.length },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const put = await fetch(created.body.url, {
      method: 'PUT',
      headers: created.body.headers,
      body: bytes,
    });
    expect(put.status).toBe(200);
    const confirmed = await call(
      'POST',
      `/v1/media/uploads/${created.body.uploadId}/confirm`,
      user,
      {},
    );
    expect(confirmed.status).toBe(202);
    return /** @type {string} */ (created.body.uploadId);
  }

  /** @param {string} uploadId */
  const recorded = (uploadId) =>
    eventually(async () => {
      const [row] = await b.infra.admin`SELECT status, key400 FROM clubs.approved_images
        WHERE upload_id = ${uploadId}`;
      return row ?? null;
    }, WAIT_MS);

  /** @param {any} user */
  const page = async (user) => (await call('GET', `/v1/clubs/${clubId}`, user)).body;

  const clubRow = async () =>
    (
      await b.infra.admin`SELECT logo_upload_id, logo_key400, cover_upload_id, cover_key400,
          cover_key1080, pending_logo_upload_id, pending_cover_upload_id
        FROM clubs.clubs WHERE id = ${clubId}`
    )[0];

  /** @param {any} body */
  const patch = (body, user = head) => call('PATCH', `/v1/clubs/${clubId}/page`, user, body);

  /** An invite code redeemed by a new student, who becomes an editor. */
  async function newEditor() {
    const made = await call('POST', `/v1/clubs/${clubId}/invites`, head, {});
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const user = await student();
    const joined = await call('POST', '/v1/club-invites/redeem', user, { code: made.body.code });
    expect(joined.status, JSON.stringify(joined.body)).toBe(200);
    return user;
  }

  beforeAll(async () => {
    b = await startBackend({
      FEED_CACHE_SECONDS: '0',
      CLUB_MAX_POSTERS: '4',
      CLUBS_ENABLED: 'true',
    });
    const sql = b.infra.admin;
    const [main] = await sql`SELECT id FROM platform.campuses
      WHERE college_id = ${COLLEGE_ID} AND slug = 'main'`;
    mainCampus = main.id;
    mod = await (await b.createStaff('moderator')).login();
    head = await student();
    const asked = await call('POST', '/v1/club-access/requests', head, {
      proposed: { name: 'Robo Club', category: 'tech', about: 'Robots.' },
      roleInClub: 'President',
      clubLink: 'https://www.instagram.com/roboclub',
      coordinatorName: 'Prof. Rao',
      coordinatorEmail: 'rao@college.example.edu',
      guidelinesVersion: GUIDELINES,
      turnstileToken: 'dev',
    });
    expect(asked.status, JSON.stringify(asked.body)).toBe(201);
    const decided = await b.call(
      'POST',
      `/v1/admin/club-requests/${asked.body.requestId}/decision`,
      { token: mod, body: { decision: 'approve', reason: 'Checked.' } },
    );
    expect(decided.status).toBe(200);
    const mine = await call('GET', '/v1/me/club-access', head);
    clubId = mine.body.grants[0].club.clubId;
    await sql`UPDATE clubs.clubs SET campus_id = ${mainCampus} WHERE id = ${clubId}`;
    editor = await newEditor();
    coAdmin = await newEditor();
    await sql`UPDATE clubs.grants SET role = 'admin'
      WHERE club_id = ${clubId} AND user_id = ${coAdmin.id} AND ended_at IS NULL`;
  }, HOOK_TIMEOUT_MS * 2);
  afterAll(async () => {
    if (b) b.moderation.verdict = 'approve';
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  it('a club with no logo or cover shows none (clients draw the placeholder)', async () => {
    const view = await page(await student());
    expect(view.logo).toBeNull();
    expect(view.page.cover).toBeNull();
    expect(view.page.pendingImages).toBeUndefined();
    expect((await page(head)).page.pendingImages).toEqual({ logo: false, cover: false });
  });

  it('only club admins may upload page images; a cover has a 5 MB cap', async () => {
    const file = { contentType: 'image/jpeg', sizeBytes: 1000 };
    for (const [user, status] of [
      [editor, 403],
      [await student(), 403],
    ]) {
      const res = await call('POST', `/v1/clubs/${clubId}/page-uploads`, user, {
        purpose: 'club_cover',
        file,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(status);
    }
    const big = await call('POST', `/v1/clubs/${clubId}/page-uploads`, head, {
      purpose: 'club_cover',
      file: { contentType: 'image/jpeg', sizeBytes: 5 * 1024 * 1024 + 1 },
    });
    expect(big.status).toBe(413);
    expect(big.body.error.code).toBe('FILE_TOO_LARGE');
    // A logo keeps the general cap.
    const logo = await call('POST', `/v1/clubs/${clubId}/page-uploads`, head, {
      purpose: 'club_logo',
      file: { contentType: 'image/jpeg', sizeBytes: 5 * 1024 * 1024 + 1 },
    });
    expect(logo.status, JSON.stringify(logo.body)).toBe(201);
    await b.infra.admin`DELETE FROM media.uploads WHERE id = ${logo.body.uploadId}`;
    const gif = await call('POST', `/v1/clubs/${clubId}/page-uploads`, head, {
      purpose: 'club_cover',
      file: { contentType: 'image/gif', sizeBytes: 1000 },
    });
    expect(gif.status).toBe(400);
  });

  it('an approved banner cover is shown at once, under clubs/, with no user id', async () => {
    const cover = await upload(head, 'club_cover', await png(1500, 500));
    await b.uploadReaches(cover, 'approved');
    await recorded(cover);
    const res = await patch({ coverUploadId: cover });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.page.cover.w1080).toMatch(/\/clubs\/[^/]+\/[^/]+_1080\.webp$/);
    expect(res.body.page.cover.w1080).not.toContain(head.id);
    expect(res.body.page.pendingImages).toEqual({ logo: false, cover: false });
    const reader = await page(await student());
    expect(reader.page.cover).toEqual(res.body.page.cover);
    expect(reader.page.pendingImages).toBeUndefined();
  });

  it('another club admin may change the cover; it waits for the check, the old one stays', async () => {
    const before = await clubRow();
    const old = (await page(head)).page.cover;
    b.moderation.verdict = 'review';
    const next = await upload(coAdmin, 'club_cover', await png(1200, 400));
    await b.uploadReaches(next, 'in_review');
    const res = await patch({ coverUploadId: next }, coAdmin);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.page.cover).toEqual(old);
    expect(res.body.page.pendingImages).toEqual({ logo: false, cover: true });
    expect((await page(await student())).page.cover).toEqual(old);
    const media = /** @type {any} */ (b.app.boot.apis.get('media'));
    await media.resolveReview(next, 'approve');
    const row = await eventually(async () => {
      const r = await clubRow();
      return r.cover_upload_id === next ? r : null;
    }, WAIT_MS);
    expect(row.pending_cover_upload_id).toBeNull();
    expect(row.cover_key400).not.toBe(before.cover_key400);
    const after = await page(await student());
    expect(after.page.cover.w400).toContain(row.cover_key400);
    b.moderation.verdict = 'approve';
  });

  it('a cover the photo check rejects is never shown; the page keeps its cover', async () => {
    const shown = (await clubRow()).cover_upload_id;
    b.moderation.verdict = 'review';
    const bad = await upload(head, 'club_cover', await png(1200, 400));
    await b.uploadReaches(bad, 'in_review');
    expect((await patch({ coverUploadId: bad })).status).toBe(200);
    const media = /** @type {any} */ (b.app.boot.apis.get('media'));
    await media.resolveReview(bad, 'reject');
    const row = await eventually(async () => {
      const r = await clubRow();
      return r.pending_cover_upload_id === null ? r : null;
    }, WAIT_MS);
    expect(row.cover_upload_id).toBe(shown);
    // The refused upload cannot be chosen again.
    const again = await patch({ coverUploadId: bad });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('VALIDATION_FAILED');
    b.moderation.verdict = 'approve';
  });

  it('a cover that is not a wide banner is refused after the check', async () => {
    const shown = (await clubRow()).cover_upload_id;
    for (const [width, height] of [
      [1080, 1080],
      [1600, 900],
      [800, 300],
      [1500, 300],
    ]) {
      const square = await upload(head, 'club_cover', await png(width, height));
      await b.uploadReaches(square, 'approved');
      expect((await recorded(square)).status).toBe('rejected');
      const res = await patch({ coverUploadId: square });
      expect(res.status, `${width}x${height}`).toBe(400);
      expect(res.body.error.message).toContain('wide banner');
      await b.infra.admin`DELETE FROM media.uploads WHERE id = ${square}`;
    }
    // Waiting when the check finishes: refused too, the old cover stays.
    b.moderation.verdict = 'review';
    const tall = await upload(head, 'club_cover', await png(600, 900));
    await b.uploadReaches(tall, 'in_review');
    expect((await patch({ coverUploadId: tall })).status).toBe(200);
    const media = /** @type {any} */ (b.app.boot.apis.get('media'));
    await media.resolveReview(tall, 'approve');
    const row = await eventually(async () => {
      const r = await clubRow();
      return r.pending_cover_upload_id === null ? r : null;
    }, WAIT_MS);
    expect(row.cover_upload_id).toBe(shown);
    expect((await recorded(tall)).status).toBe('rejected');
    b.moderation.verdict = 'approve';
  });

  it('an image must be my own, of the right kind, and uploaded', async () => {
    const theirs = await upload(coAdmin, 'club_cover', await png(1500, 500));
    await b.uploadReaches(theirs, 'approved');
    const notMine = await patch({ coverUploadId: theirs });
    expect(notMine.status).toBe(400);
    expect(notMine.body.error.details).toMatchObject({ field: 'coverUploadId' });
    const logo = await upload(head, 'club_logo', await png(600, 600));
    await b.uploadReaches(logo, 'approved');
    const wrongKind = await patch({ coverUploadId: logo });
    expect(wrongKind.status).toBe(400);
    expect((await patch({ coverUploadId: randomUUID() })).status).toBe(400);
    const pending = await call('POST', `/v1/clubs/${clubId}/page-uploads`, head, {
      purpose: 'club_cover',
      file: { contentType: 'image/jpeg', sizeBytes: 1000 },
    });
    const early = await patch({ coverUploadId: pending.body.uploadId });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('UPLOAD_NOT_UPLOADED');
    // An editor may not change the page at all.
    expect((await patch({ logoUploadId: logo }, editor)).status).toBe(403);
    await b.infra
      .admin`DELETE FROM media.uploads WHERE id IN (${theirs}, ${pending.body.uploadId})`;
  });

  it('the claimer (an admin) sets the real logo; the placeholder goes', async () => {
    const logo = await upload(head, 'club_logo', await png(600, 600));
    await b.uploadReaches(logo, 'approved');
    await recorded(logo);
    const res = await patch({ logoUploadId: logo });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.logo.w400).toMatch(/\/clubs\//);
    const card = (
      await call('GET', '/v1/club-directory?limit=50', await student())
    ).body.items.find((/** @type {any} */ c) => c.clubId === clubId);
    expect(card.logo).toEqual(res.body.logo);
  });

  it('null removes the cover; a replaced image is released', async () => {
    const row = await clubRow();
    const old = row.cover_upload_id;
    expect(old).not.toBeNull();
    const res = await patch({ coverUploadId: null });
    expect(res.status).toBe(200);
    expect(res.body.page.cover).toBeNull();
    // The replaced upload is forgotten by media and clubs.
    const [gone] = await b.infra.admin`SELECT id FROM media.uploads WHERE id = ${old}`;
    expect(gone).toBeUndefined();
    const [image] = await b.infra.admin`SELECT upload_id FROM clubs.approved_images
      WHERE upload_id = ${old}`;
    expect(image).toBeUndefined();
  });

  it('clubs.tick releases page images no club uses a week after their check', async () => {
    const sql = b.infra.admin;
    const unused = await upload(head, 'club_cover', await png(1500, 500));
    await b.uploadReaches(unused, 'approved');
    await recorded(unused);
    const kept = (await clubRow()).logo_upload_id;
    await sql`UPDATE clubs.approved_images SET at = now() - interval '8 days'
      WHERE upload_id IN (${unused}, ${kept})`;
    await b.app.platform.jobs.add('clubs.tick', {});
    await eventually(async () => {
      const [r] =
        await sql`SELECT upload_id FROM clubs.approved_images WHERE upload_id = ${unused}`;
      return r ? null : true;
    }, WAIT_MS);
    const [media] = await sql`SELECT id FROM media.uploads WHERE id = ${unused}`;
    expect(media).toBeUndefined();
    // The shown logo stays.
    const [logo] = await sql`SELECT upload_id FROM clubs.approved_images WHERE upload_id = ${kept}`;
    expect(logo).toBeDefined();
    expect((await clubRow()).logo_key400).toMatch(/^clubs\//);
  });
});
