// @ts-check
import { ProfileCard } from '@vouch/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startPrivacyBackend, WAIT_MS } from './helpers.js';

/** @typedef {Awaited<ReturnType<typeof startPrivacyBackend>>} Backend */

describe(
  'private / public profiles (real Postgres, Redis, S3, workers)',
  { timeout: 120_000 },
  () => {
    /** @type {Backend} */
    let h;
    /** @type {any} */
    let profiles;

    beforeAll(async () => {
      h = await startPrivacyBackend();
      profiles = h.app.boot.apis.get('profiles');
    }, HOOK_TIMEOUT_MS);

    afterAll(async () => {
      await h?.stop();
    }, HOOK_TIMEOUT_MS);

    /**
     * A complete user who is private, with a verified face on every photo.
     * @param {{ visibleFields?: string[], name?: string }} [options]
     */
    async function privateUser(options = {}) {
      const user = await h.completeUser({ name: options.name ?? 'Asha Verma' });
      await h.verifyFace(user);
      await h.flagOn();
      const res = await h.putPrivacy(user.token, {
        mode: 'private',
        visibleFields: options.visibleFields ?? ['bio'],
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return user;
    }

    /** Waits until every approved photo of the user is where it should be. @param {string} id */
    const moved = (id) =>
      h.eventually(async () => {
        const photos = await h.photosOf(id);
        return photos.every((p) => p.location === p.target_location) ? photos : null;
      }, WAIT_MS);

    it('with the flag off a new profile is public and the privacy endpoints refuse', async () => {
      const user = await h.completeUser({}, true);
      const [row] = await h.infra
        .admin`SELECT visibility_mode FROM profiles.profiles WHERE user_id = ${user.id}`;
      expect(row.visibility_mode).toBe('public');
      const refused = await h.putPrivacy(user.token, { mode: 'private' });
      expect(refused.status, JSON.stringify(refused.body)).toBe(403);
      expect(refused.body.error.code).toBe('PROFILE_PRIVACY_UNAVAILABLE');
    });

    it('private mode needs a verified-face cover photo and explains why not', async () => {
      const user = await h.completeUser();
      await h.flagOn();
      const state = await h.getPrivacy(user.token);
      expect(state.body).toMatchObject({
        mode: 'public',
        privateAvailable: false,
        unavailableReason: 'no_face_verification',
        eligiblePhotoIds: [],
      });
      const refused = await h.putPrivacy(user.token, { mode: 'private' });
      expect(refused.status).toBe(422);
      expect(refused.body.error.code).toBe('PROFILE_PRIVACY_NO_COVER');
      // The refusal changed nothing.
      const [row] = await h.infra
        .admin`SELECT visibility_mode FROM profiles.profiles WHERE user_id = ${user.id}`;
      expect(row.visibility_mode).toBe('public');
    });

    it('a stranger sees only the preview; a match sees everything; unmatch ends it at once', async () => {
      const owner = await privateUser({ visibleFields: ['bio'] });
      const stranger = await h.completeUser({ name: 'Ravi Kumar' });
      const friend = await h.completeUser({ name: 'Meera Rao', gender: 1 });
      const matchId = await h.match(owner, friend);

      await h.flagOn();
      const [preview] = await profiles.getCardsFor(stranger.id, [owner.id]);
      expect(ProfileCard.parse(preview)).toMatchObject({
        view: 'preview',
        name: 'Asha',
        lockedPhotos: 1,
        lockedDetails: true,
      });
      expect(preview.photos).toHaveLength(1);
      expect(preview.bio).toContain('comfortably longer');
      expect(preview.interests).toBeUndefined();
      expect(preview.lookingFor).toBeUndefined();
      expect(preview.prompts).toBeUndefined();
      expect(JSON.stringify(preview)).not.toContain('private-photos');

      const [full] = await profiles.getCardsFor(friend.id, [owner.id]);
      expect(ProfileCard.parse(full)).toMatchObject({ view: 'full', name: 'Asha Verma' });
      expect(full.photos).toHaveLength(2);
      expect(full.interests).toEqual([101, 201, 301]);

      const [self] = await profiles.getCardsFor(owner.id, [owner.id]);
      expect(self.view).toBe('full');

      const gone = await h.call('POST', `/v1/matches/${matchId}/unmatch`, {
        token: friend.token,
        body: {},
      });
      expect(gone.status).toBe(200);
      const [after] = await profiles.getCardsFor(friend.id, [owner.id]);
      expect(after.view).toBe('preview');
      expect(after.photos).toHaveLength(1);
    });

    it('hidden photos move to the private prefix; public URLs stop working; signed URLs work for matches only', async () => {
      const owner = await privateUser({ visibleFields: [] });
      const before = await h.photosOf(owner.id);
      const photos = await moved(owner.id);
      expect(photos.map((p) => p.location).sort()).toEqual(['private', 'public']);

      const hidden = photos.find((p) => p.location === 'private');
      const cover = photos.find((p) => p.location === 'public');
      expect(hidden?.key_1080).toMatch(/^private-photos\//);
      expect(cover?.key_1080).toMatch(/^photos\//);
      const old = before.find((p) => p.id === hidden?.id);
      expect(old?.key_1080).not.toBe(hidden?.key_1080);
      // The old public object is gone, the new one is private.
      expect(await h.storage.head(/** @type {string} */ (old?.key_1080))).toBeNull();
      expect(await h.storage.head(/** @type {string} */ (hidden?.key_1080))).not.toBeNull();
      // Through the CDN base URL, the old public URL is a 404.
      const publicUrl = `${h.app.platform.config.CDN_BASE_URL.replace(/\/+$/, '')}/${old?.key_1080}`;
      expect((await fetch(publicUrl)).status).toBeGreaterThanOrEqual(400);

      const friend = await h.completeUser({ name: 'Meera Rao', gender: 1 });
      await h.match(owner, friend);
      const [full] = await profiles.getCardsFor(friend.id, [owner.id]);
      const urls = full.photos.map((/** @type {any} */ p) => p.w1080);
      expect(urls.some((/** @type {string} */ u) => u.includes('X-Amz-Signature'))).toBe(true);
      expect(urls.some((/** @type {string} */ u) => u.includes('X-Amz-Expires=60'))).toBe(true);
      for (const url of urls) expect((await fetch(url)).status).toBe(200);

      // A stranger gets no URL of the hidden photo, and the ones in the preview are public.
      const stranger = await h.completeUser({ name: 'Ravi Kumar' });
      const [preview] = await profiles.getCardsFor(stranger.id, [owner.id]);
      expect(JSON.stringify(preview)).not.toContain('X-Amz');
      expect(JSON.stringify(preview)).not.toContain(hidden?.id ?? 'x');
    });

    it('switching back to public moves photos home and shows everything at once', async () => {
      const owner = await privateUser();
      await moved(owner.id);
      const stranger = await h.completeUser({ name: 'Ravi Kumar' });
      const res = await h.putPrivacy(owner.token, { mode: 'public' });
      expect(res.status).toBe(200);
      // Immediately: a full card, before any file moved.
      const [card] = await profiles.getCardsFor(stranger.id, [owner.id]);
      expect(card.view).toBeUndefined();
      expect(card.photos).toHaveLength(2);
      const photos = await moved(owner.id);
      expect(photos.every((p) => p.location === 'public' && /^photos\//.test(p.key_1080))).toBe(
        true,
      );
      const [after] = await profiles.getCardsFor(stranger.id, [owner.id]);
      for (const p of after.photos) expect((await fetch(p.w1080)).status).toBe(200);
    });

    it('a block wins over a match and over a public profile', async () => {
      const owner = await privateUser();
      const friend = await h.completeUser({ name: 'Meera Rao', gender: 1 });
      await h.match(owner, friend);
      const blocked = await h.call('POST', '/v1/blocks', {
        token: owner.token,
        body: { targetId: friend.publicId },
      });
      expect(blocked.status).toBe(200);
      expect(await profiles.getCardsFor(friend.id, [owner.id])).toEqual([]);
      expect(await profiles.getCardsFor(owner.id, [friend.id])).toEqual([]);
    });
  },
);
