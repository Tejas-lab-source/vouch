// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startPrivacyBackend, WAIT_MS } from './helpers.js';

/**
 * The access matrix and the leak invariant (Phase 20, ADR 0083): every viewer kind against a
 * private owner, on every HTTP surface, and a scan of what each viewer received for anything
 * that is hidden from them.
 */
describe('profile privacy: access matrix and leak invariant', { timeout: 180_000 }, () => {
  /** @type {Awaited<ReturnType<typeof startPrivacyBackend>>} */
  let h;
  /** @type {any} */
  let profiles;
  /** @type {any} */
  let owner;
  /** @type {any} */
  let stranger;
  /** @type {any} */
  let matched;
  /** @type {any} */
  let unmatched;
  /** @type {any} */
  let blocker;
  /** @type {string[]} */
  let secrets = [];

  beforeAll(async () => {
    h = await startPrivacyBackend();
    profiles = h.app.boot.apis.get('profiles');
    owner = await h.completeUser({ name: 'Asha Verma' });
    const bio = await h.call('PATCH', '/v1/me/profile', {
      token: owner.token,
      body: { bio: 'Zebra-quartz secret bio of Asha, long enough to be valid.' },
    });
    expect(bio.status, JSON.stringify(bio.body)).toBe(200);
    await h.verifyFace(owner);
    await h.flagOn();
    const res = await h.putPrivacy(owner.token, { mode: 'private', visibleFields: [] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    await h.eventually(async () => {
      const photos = await h.photosOf(owner.id);
      return photos.every((/** @type {any} */ p) => p.location === p.target_location);
    }, WAIT_MS);
    stranger = await h.completeUser({ name: 'Ravi Kumar' });
    matched = await h.completeUser({ name: 'Meera Rao', gender: 1 });
    unmatched = await h.completeUser({ name: 'Kabir Jain', gender: 1 });
    blocker = await h.completeUser({ name: 'Dev Patel' });
    await h.match(owner, matched);
    const matchId = await h.match(owner, unmatched);
    await h.call('POST', `/v1/matches/${matchId}/unmatch`, { token: unmatched.token, body: {} });
    const photos = await h.photosOf(owner.id);
    const hidden = photos.filter((/** @type {any} */ p) => p.location === 'private');
    secrets = [
      ...hidden.flatMap((/** @type {any} */ p) => [p.id, p.key_1080, p.key_400]),
      'Zebra-quartz', // the bio, hidden (no visible fields)
      'private-photos',
    ];
  }, HOOK_TIMEOUT_MS * 3);

  afterAll(async () => {
    await h?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {string} json @param {string[]} values */
  const leaks = (json, values) => values.filter((v) => v && json.includes(v));

  it('card access by viewer kind', async () => {
    const view = async (/** @type {any} */ viewer) =>
      (await profiles.getCardsFor(viewer.id, [owner.id]))[0];
    expect((await view(stranger)).view).toBe('preview');
    expect((await view(unmatched)).view).toBe('preview');
    expect((await view(matched)).view).toBe('full');
    expect((await view(owner)).view).toBe('full');
    const staff = await profiles.getStaffCard(owner.id);
    expect(staff.view).toBe('full');
  });

  it('a blocked viewer sees nothing', async () => {
    await h.call('POST', '/v1/blocks', {
      token: owner.token,
      body: { targetId: blocker.publicId },
    });
    expect(await profiles.getCardsFor(blocker.id, [owner.id])).toEqual([]);
  });

  it('no HTTP surface leaks hidden data to a non-match', async () => {
    for (const viewer of [stranger, unmatched]) {
      const bodies = [];
      for (const path of ['/v1/deck', '/v1/matches', '/v1/conversations', '/v1/me/likes/count']) {
        const res = await h.call('GET', path, { token: viewer.token });
        expect(res.status, path).toBeLessThan(500);
        bodies.push(JSON.stringify(res.body));
      }
      for (const body of bodies) expect(leaks(body, secrets)).toEqual([]);
    }
  });

  it('the stranger deck shows the owner as a preview', async () => {
    const res = await h.call('GET', '/v1/deck', { token: stranger.token });
    const card = (res.body.cards ?? []).find((/** @type {any} */ c) => c.userId === owner.publicId);
    if (card) {
      expect(card.view).toBe('preview');
      expect(leaks(JSON.stringify(card), secrets)).toEqual([]);
    }
  });

  it('a match sees the full profile on its surfaces and the owner is unchanged', async () => {
    const list = await h.call('GET', '/v1/matches', { token: matched.token });
    expect(list.status).toBe(200);
    const convs = await h.call('GET', '/v1/conversations', { token: matched.token });
    expect(JSON.stringify(convs.body)).toContain('Asha');
    const mine = await h.call('GET', '/v1/me/profile', { token: owner.token });
    expect(mine.body.privacy.mode).toBe('private');
  });

  it('the unmatched conversation no longer shows the full profile', async () => {
    const convs = await h.call('GET', '/v1/conversations', { token: unmatched.token });
    expect(leaks(JSON.stringify(convs.body), secrets)).toEqual([]);
  });

  it('the owner export is unchanged and complete', async () => {
    const res = await h.call('GET', '/v1/me/export', { token: owner.token });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).toContain('Zebra-quartz');
  });
});
