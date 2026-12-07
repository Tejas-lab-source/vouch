// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';
import { SEARCH_ENV, searchHelpers } from './helpers.js';

describe('people search: the basics (Phase 21)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof searchHelpers>} */
  let s;

  beforeAll(async () => {
    b = await startBackend(SEARCH_ENV);
    s = searchHelpers(b);
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  it('finds a person by name, likes them, and a like back is a match', async () => {
    const seeker = await s.searchUser({ name: 'Zoya' });
    const target = await s.searchUser({ name: 'Meerakshi' });
    expect(await s.found(seeker, { name: 'Meera' })).toEqual([target.publicId]);
    expect((await s.like(seeker, target.publicId)).body).toEqual({ ok: true });
    const again = await s.search(seeker, { name: 'Meera' });
    expect(again.body.results[0].relation).toBe('liked');
    // The other person finds the seeker, likes back: a match.
    expect(await s.found(target, { name: 'Zoy' })).toEqual([seeker.publicId]);
    await s.like(target, seeker.publicId);
    const after = await s.search(target, { name: 'Zoya' });
    expect(after.body.results[0].relation).toBe('matched');
    const [row] = await s.sql`SELECT source FROM matching.swipes WHERE swiper_id = ${seeker.id}`;
    expect(row?.source).toBe('search');
  });
});
