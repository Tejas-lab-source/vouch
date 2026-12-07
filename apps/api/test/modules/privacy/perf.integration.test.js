// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startPrivacyBackend, WAIT_MS } from './helpers.js';

/**
 * A light latency check (k6 is not available in every environment; `load/k6/privacy.js` is the
 * full run). Mixed private and public owners, a stranger and a match as viewers: p95 of the card
 * read against the 800 ms target, and what signing private photo URLs adds.
 */
describe('profile privacy: card read latency', { timeout: 300_000 }, () => {
  /** @type {Awaited<ReturnType<typeof startPrivacyBackend>>} */
  let h;
  /** @type {any} */
  let profiles;
  /** @type {any[]} */
  const owners = [];
  /** @type {any[]} */
  const publics = [];
  /** @type {any} */
  let stranger;
  /** @type {any} */
  let friend;

  beforeAll(async () => {
    h = await startPrivacyBackend();
    profiles = h.app.boot.apis.get('profiles');
    stranger = await h.completeUser({ name: 'Ravi Kumar' });
    friend = await h.completeUser({ name: 'Meera Rao', gender: 1 });
    for (let i = 0; i < 3; i += 1) {
      const owner = await h.completeUser({ name: `Owner${i}` });
      await h.verifyFace(owner);
      await h.flagOn();
      const res = await h.putPrivacy(owner.token, { mode: 'private', visibleFields: ['bio'] });
      expect(res.status).toBe(200);
      await h.match(owner, friend);
      owners.push(owner);
      publics.push(await h.completeUser({ name: `Public${i}` }));
    }
    await h.eventually(async () => {
      for (const o of owners) {
        const photos = await h.photosOf(o.id);
        if (!photos.every((/** @type {any} */ p) => p.location === p.target_location)) return null;
      }
      return true;
    }, WAIT_MS);
  }, HOOK_TIMEOUT_MS * 6);

  afterAll(async () => {
    await h?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {() => Promise<unknown>} fn @param {number} n */
  async function measure(fn, n) {
    await fn();
    const times = [];
    for (let i = 0; i < n; i += 1) {
      const start = performance.now();
      await fn();
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    return { p50: times[Math.floor(n * 0.5)], p95: times[Math.floor(n * 0.95)] };
  }

  it('reads cards for mixed private and public owners well under 800 ms (p95)', async () => {
    const ids = [...owners, ...publics].map((u) => u.id);
    const stranger_ = await measure(() => profiles.getCardsFor(stranger.id, ids), 100);
    const matched = await measure(() => profiles.getCardsFor(friend.id, ids), 100);
    const publicOnly = await measure(
      () =>
        profiles.getCardsFor(
          friend.id,
          publics.map((u) => u.id),
        ),
      100,
    );
    const privateMatched = await measure(
      () =>
        profiles.getCardsFor(
          friend.id,
          owners.map((u) => u.id),
        ),
      100,
    );
    const http = await measure(() => h.call('GET', '/v1/deck', { token: stranger.token }), 60);
    process.stdout.write(
      `PRIVACY_PERF ${JSON.stringify({
        strangerMixed: stranger_,
        matchedMixed: matched,
        publicOnly,
        privateMatchedSigned: privateMatched,
        signingOverheadP95Ms: privateMatched.p95 - publicOnly.p95,
        deckHttp: http,
      })}\n`,
    );
    for (const m of [stranger_, matched, http]) expect(m.p95).toBeLessThan(800);
  });
});
