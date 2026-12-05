// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend, WAIT_MS } from '../phase10/harness.js';

/**
 * Phase 17, Stage 2 (ADR 0060) over HTTP and the real event pipeline: counters follow swipes,
 * the two controls work, export and erasure cover the taste data, and no response exposes it.
 */
describe('learning from swipes, end to end (Phase 17, Stage 2)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;

  beforeAll(async () => {
    b = await startBackend();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  const redis = () => b.app.platform.redis.command;
  /** @param {string} id */
  const counters = (id) => redis().hgetall(`discovery:taste:${id}`);
  /** @param {any} user @param {any} target @param {'like' | 'pass'} direction */
  const swipe = async (user, target, direction) => {
    for (let attempt = 0; ; attempt += 1) {
      await redis().sadd(`discovery:served:${user.id}`, target.id);
      const res = await b.call('POST', '/v1/swipes', {
        token: user.token,
        body: { swipeId: randomUUID(), targetId: target.publicId, direction },
      });
      if (res.body?.error?.code !== 'NOT_SERVED' || attempt === 5) return res;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  };
  /** Two users with complete profiles who can see each other. */
  const pair = async () => {
    const [a, c] = [await b.signUp(), await b.signUp()];
    for (const [i, user] of [a, c].entries()) await b.completeProfile(user, { gender: i % 2 });
    return [a, c];
  };

  it('a like writes counters; the controls need a signed-in student and validate their input', async () => {
    const [a, c] = await pair();
    expect((await swipe(a, c, 'like')).status).toBe(200);
    await eventually(async () => (await counters(a.id))['_|l'] === '100' || null, WAIT_MS);
    expect((await counters(a.id))['#|s']).toBe('1');

    for (const [method, path] of /** @type {const} */ ([
      ['GET', '/v1/me/personalisation'],
      ['PUT', '/v1/me/personalisation'],
      ['POST', '/v1/me/recommendations/reset'],
    ])) {
      expect(
        (await b.call(method, path, { body: method === 'PUT' ? { personalise: true } : undefined }))
          .status,
      ).toBe(401);
    }
    const bad = await b.call('PUT', '/v1/me/personalisation', {
      token: a.token,
      body: { personalise: 'no' },
    });
    expect([400, 422]).toContain(bad.status);
    const extra = await b.call('PUT', '/v1/me/personalisation', {
      token: a.token,
      body: { personalise: true, taste: 1 },
    });
    expect([400, 422]).toContain(extra.status);
  }, 90_000);

  it('Personalise my deck off stops learning at once; on resumes; each student has their own setting', async () => {
    const [a, c] = await pair();
    const get = async (/** @type {any} */ user) =>
      (await b.call('GET', '/v1/me/personalisation', { token: user.token })).body;
    expect(await get(a)).toEqual({ personalise: true });
    const off = await b.call('PUT', '/v1/me/personalisation', {
      token: a.token,
      body: { personalise: false },
    });
    expect(off.status).toBe(200);
    expect(off.body).toEqual({ personalise: false });
    expect(await get(a)).toEqual({ personalise: false });
    expect(await get(c)).toEqual({ personalise: true });
    await swipe(a, c, 'like');
    await swipe(c, a, 'like'); // c still learns
    await eventually(async () => (await counters(c.id))['_|l'] === '100' || null, WAIT_MS);
    expect(await counters(a.id)).toEqual({});
    await b.call('PUT', '/v1/me/personalisation', { token: a.token, body: { personalise: true } });
    expect(await get(a)).toEqual({ personalise: true });
  }, 90_000);

  it('Reset my recommendations clears counters and the stored summary; export has the plain-words summary', async () => {
    const [a, c] = await pair();
    await swipe(a, c, 'like');
    await eventually(async () => (await counters(a.id))['_|l'] === '100' || null, WAIT_MS);
    // The scheduled snapshot, run now.
    await eventually(async () => {
      const [row] = await b.infra
        .admin`SELECT count(*)::int AS n FROM discovery.taste_counts WHERE user_id = ${a.id}`;
      if ((row?.n ?? 0) > 0) return true;
      await b.app.platform.jobs?.runNow?.('discovery.tasteSnapshot').catch(() => {});
      return null;
    }, 2_000).catch(() => {});
    const exported = await b.call('GET', '/v1/me/export', { token: a.token });
    const words = exported.body.data.discovery.recommendations;
    expect(words).toMatchObject({ personaliseMyDeck: true });
    expect(typeof words.note).toBe('string');
    expect(JSON.stringify(words)).not.toContain(c.id);
    expect(JSON.stringify(words)).not.toContain(c.publicId);

    const reset = await b.call('POST', '/v1/me/recommendations/reset', {
      token: a.token,
      body: {},
    });
    expect(reset.status).toBe(200);
    expect(reset.body).toEqual({ reset: true });
    expect(await counters(a.id)).toEqual({});
    expect(await redis().get(`discovery:tastesum:${a.id}`)).toBeNull();
    const left = await b.infra.admin`SELECT
      (SELECT count(*)::int FROM discovery.taste_counts WHERE user_id = ${a.id}) AS counts,
      (SELECT count(*)::int FROM discovery.taste_summary WHERE user_id = ${a.id}) AS summaries`;
    expect(left[0]).toEqual({ counts: 0, summaries: 0 });
  }, 90_000);

  it('deleting the account clears counters and settings', async () => {
    const [a, c] = await pair();
    await b.call('PUT', '/v1/me/personalisation', { token: c.token, body: { personalise: false } });
    await swipe(a, c, 'like');
    await eventually(async () => (await counters(a.id))['_|l'] === '100' || null, WAIT_MS);
    expect((await b.call('DELETE', '/v1/me', { token: a.token })).status).toBeLessThan(300);
    await eventually(async () => Object.keys(await counters(a.id)).length === 0 || null, WAIT_MS);
    expect(await redis().get(`discovery:tastesum:${a.id}`)).toBeNull();
    const [row] = await b.infra
      .admin`SELECT count(*)::int AS n FROM discovery.taste_settings WHERE user_id = ${a.id}`;
    expect(row?.n).toBe(0);
  }, 90_000);

  it('no response exposes scores, taste, reciprocity, relevance or variants', async () => {
    const [a, c] = await pair();
    await swipe(c, a, 'like'); // a one-sided like must not be visible either
    const responses = [
      await b.call('GET', '/v1/deck', { token: a.token }),
      await b.call('GET', '/v1/me/personalisation', { token: a.token }),
      await b.call('GET', '/v1/config', { token: a.token }),
      await b.call('GET', '/v1/me/export', { token: a.token }),
    ];
    for (const res of responses) {
      const text = JSON.stringify(res.body).toLowerCase();
      for (const word of [
        'relevance',
        'reciprocity',
        '"score"',
        'variant',
        'experiment',
        'tastescore',
        'likechance',
      ]) {
        expect(text, word).not.toContain(word);
      }
      expect(text).not.toContain(c.id);
    }
  }, 90_000);
});
