// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { jpegWithGps } from '../media/images.js';
import { startBackend, WAIT_MS } from '../phase10/harness.js';

/**
 * Phase 15B, Stage 0 (ADR 0040): what an upload is for. Old clients are unchanged (profile
 * photos by default); post images and club logos are published under their own prefix with no
 * user id; profiles ignores them; a club proof is private and never processed.
 */
describe('media purposes (Phase 15B, Stage 0)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {any} */
  let media;

  beforeAll(async () => {
    b = await startBackend();
    media = b.app.boot.apis.get('media');
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {any} user @param {'post_image' | 'club_logo' | 'club_proof'} purpose @param {Buffer} bytes */
  async function upload(user, purpose, bytes) {
    const created = await media.createUpload({
      userId: user.id,
      purpose,
      contentType: 'image/jpeg',
      sizeBytes: bytes.length,
    });
    const put = await fetch(created.url, {
      method: 'PUT',
      headers: created.headers,
      body: bytes,
    });
    expect(put.status).toBe(200);
    const confirmed = await b.call('POST', `/v1/media/uploads/${created.uploadId}/confirm`, {
      token: user.token,
      body: {},
    });
    expect(confirmed.status).toBe(202);
    return /** @type {string} */ (created.uploadId);
  }

  it('the public route uploads profile photos only (old clients unchanged)', async () => {
    const user = await b.signUp();
    const refused = await b.call('POST', '/v1/media/uploads', {
      token: user.token,
      body: { contentType: 'image/jpeg', sizeBytes: 1000, purpose: 'post_image' },
    });
    expect(refused.status).toBe(400);
    const explicit = await b.call('POST', '/v1/media/uploads', {
      token: user.token,
      body: { contentType: 'image/jpeg', sizeBytes: 1000, purpose: 'profile_photo' },
    });
    expect(explicit.status).toBe(201);
    const [row] = await b.infra.admin`SELECT purpose FROM media.uploads
      WHERE id = ${explicit.body.uploadId}`;
    expect(row.purpose).toBe('profile_photo');
  });

  it('a post image is published under posts/ with no user id, never on the profile or in its limit', async () => {
    const user = await b.signUp();
    await b.completeProfile(user);
    const before = await b.call('GET', '/v1/me/profile', { token: user.token });
    const id = await upload(user, 'post_image', await jpegWithGps({ width: 900, height: 700 }));
    await b.uploadReaches(id, 'approved');
    const [row] = await b.infra
      .admin`SELECT purpose, photo_key FROM media.uploads WHERE id = ${id}`;
    expect(row.purpose).toBe('post_image');
    const key = `posts/${row.photo_key}/${id}_1080.webp`;
    expect(await b.storage.head(key)).not.toBeNull();
    expect(key).not.toContain(user.id);
    expect(key).not.toContain(user.publicId);
    // Profiles ignores it: no new photo, and the profile still has its own photos.
    const after = await b.call('GET', '/v1/me/profile', { token: user.token });
    expect(after.body.photos).toEqual(before.body.photos);
    const photoRows = await b.infra.admin`SELECT 1 FROM profiles.photos WHERE id = ${id}`;
    expect(photoRows).toHaveLength(0);
    // Six profile uploads are still allowed (post images have their own limit).
    for (let i = 0; i < 4; i += 1) {
      const next = await b.call('POST', '/v1/media/uploads', {
        token: user.token,
        body: { contentType: 'image/jpeg', sizeBytes: 1000 },
      });
      expect(next.status).toBe(201);
    }
    const seventh = await b.call('POST', '/v1/media/uploads', {
      token: user.token,
      body: { contentType: 'image/jpeg', sizeBytes: 1000 },
    });
    expect(seventh.body.error.code).toBe('PHOTO_LIMIT_REACHED');
  });

  it('a club logo goes under clubs/; post images have their own limit', async () => {
    const user = await b.signUp();
    const id = await upload(user, 'club_logo', await jpegWithGps({ width: 400, height: 400 }));
    await b.uploadReaches(id, 'approved');
    const [row] = await b.infra.admin`SELECT photo_key FROM media.uploads WHERE id = ${id}`;
    expect(await b.storage.head(`clubs/${row.photo_key}/${id}_400.webp`)).not.toBeNull();
    // club_logo limit is 2 open uploads.
    await media.createUpload({
      userId: user.id,
      purpose: 'club_logo',
      contentType: 'image/jpeg',
      sizeBytes: 100,
    });
    await expect(
      media.createUpload({
        userId: user.id,
        purpose: 'club_logo',
        contentType: 'image/jpeg',
        sizeBytes: 100,
      }),
    ).rejects.toMatchObject({ code: 'PHOTO_LIMIT_REACHED' });
  });

  it('a club proof is private, never processed or published, and read once', async () => {
    const user = await b.signUp();
    const bytes = await jpegWithGps({ width: 640, height: 480 });
    const id = await upload(user, 'club_proof', bytes);
    const [row] = await b.infra.admin`SELECT status, raw_key FROM media.uploads WHERE id = ${id}`;
    expect(row).toEqual({ status: 'uploaded', raw_key: `verification/club-proof/${id}` });
    // Never processed: no job, no variants, nothing public.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const [still] = await b.infra.admin`SELECT status FROM media.uploads WHERE id = ${id}`;
    expect(still.status).toBe('uploaded');
    const someoneElse = await b.signUp();
    expect(await media.takeProof(id, someoneElse.id)).toBeNull();
    const taken = await media.takeProof(id, user.id);
    expect(Buffer.from(taken).equals(bytes)).toBe(true);
    expect(await media.takeProof(id, user.id)).toBeNull();
    expect(await b.storage.head(`verification/club-proof/${id}`)).toBeNull();
  });

  it('account deletion erases profile photos and proofs, and leaves club images to their club', async () => {
    const user = await b.signUp();
    const profile = await b.uploadPhoto(user.token);
    await b.uploadReaches(profile, 'approved');
    const post = await upload(user, 'post_image', await jpegWithGps({ width: 500, height: 500 }));
    await b.uploadReaches(post, 'approved');
    await upload(user, 'club_proof', await jpegWithGps({ width: 300, height: 300 }));
    const now = new Date().toISOString();
    await b.infra.admin`INSERT INTO platform.outbox (name, version, payload)
      VALUES ('user.deleted.v1', 1, ${b.infra.admin.json({ userId: user.id, deletedAt: now, eraseBy: now })})`;
    await eventually(async () => {
      const rows = await b.infra
        .admin`SELECT purpose FROM media.uploads WHERE user_id = ${user.id}`;
      return rows.length === 1 ? rows : null;
    }, WAIT_MS);
    const [left] = await b.infra
      .admin`SELECT id, purpose FROM media.uploads WHERE user_id = ${user.id}`;
    expect(left).toEqual({ id: post, purpose: 'post_image' });
  });
});
