// @ts-check
import { describe, expect, it } from 'vitest';
import { makeVisibilityJobs } from '../../../src/modules/profiles/application/visibility.js';
import { movedKey } from '../../../src/modules/profiles/adapters/photo-keys.js';

/** @param {Partial<import('../../../src/modules/profiles/ports.js').PhotoRecord>} [over] */
function photo(over = {}) {
  return {
    id: 'p1',
    userId: 'u1',
    status: /** @type {const} */ ('approved'),
    position: 1,
    key1080: 'photos/a-1080',
    key400: 'photos/a-400',
    location: /** @type {const} */ ('public'),
    targetLocation: /** @type {const} */ ('private'),
    ...over,
  };
}

/** @param {any[]} rows @param {{ failCopy?: number }} [opts] */
function setup(rows, opts = {}) {
  const calls = {
    copied: /** @type {any[]} */ ([]),
    deleted: /** @type {string[]} */ ([]),
    purged: /** @type {string[]} */ ([]),
    invalidated: 0,
    gauges: /** @type {any[]} */ ([]),
  };
  let failCopy = opts.failCopy ?? 0;
  /** @type {any} */
  const stores = {
    photos: {
      modeCounts: async () => ({ public: 1 }),
      listForUser: async () => rows.map((r) => ({ ...r })),
      pendingMoves: async () => rows.filter((r) => r.location !== r.targetLocation),
      publicHiddenCount: async () =>
        rows.filter((r) => r.location === 'public' && r.targetLocation === 'private').length,
      findForUpdate: async (/** @type {string} */ id) => rows.find((r) => r.id === id) ?? null,
      setLocation: async (
        /** @type {string} */ id,
        /** @type {any} */ loc,
        /** @type {any} */ keys,
      ) => {
        const r = rows.find((x) => x.id === id);
        r.location = loc;
        r.key1080 = keys.w1080;
        r.key400 = keys.w400;
      },
    },
  };
  /** @type {any} */
  const deps = {
    uow: { run: async (/** @type {any} */ fn) => fn({ stores }) },
    read: async (/** @type {any} */ fn) => fn(stores),
    cards: { invalidate: async () => void (calls.invalidated += 1) },
    clock: { now: () => new Date() },
    movedKey,
    media: {
      copyPhoto: async (/** @type {any} */ c) => {
        if (failCopy > 0) {
          failCopy -= 1;
          throw new Error('storage down');
        }
        calls.copied.push(c);
      },
      deleteObjects: async (/** @type {string[]} */ k) => void calls.deleted.push(...k),
      purgeCdn: async (/** @type {string[]} */ k) => void calls.purged.push(...k),
    },
    metrics: { count: () => {}, setGauge: (/** @type {any} */ ...a) => calls.gauges.push(a) },
    enqueueReconcile: () => {},
  };
  const jobs = makeVisibilityJobs(deps, { reconcile: async () => ({ moves: true }) });
  return { jobs, calls, rows };
}

describe('photo move job (ADR 0082)', () => {
  it('moves to NEW keys under the private prefix, deletes the old objects and purges the CDN', async () => {
    const { jobs, calls, rows } = setup([photo()]);
    const out = await jobs.photoVisibility({ userId: 'u1' });
    expect(out.moved).toBe(1);
    expect(rows[0].location).toBe('private');
    expect(rows[0].key1080).toMatch(/^private-photos\//);
    expect(rows[0].key1080).not.toBe('photos/a-1080');
    expect(calls.deleted).toEqual(['photos/a-1080', 'photos/a-400']);
    expect(calls.purged).toEqual(['photos/a-1080', 'photos/a-400']);
    expect(calls.invalidated).toBeGreaterThan(0);
  });

  it('is idempotent: a second run moves nothing and purges nothing', async () => {
    const { jobs, calls } = setup([photo()]);
    await jobs.photoVisibility({ userId: 'u1' });
    const purges = calls.purged.length;
    const out = await jobs.photoVisibility({ userId: 'u1' });
    expect(out.moved).toBe(0);
    expect(calls.purged.length).toBe(purges);
  });

  it('retries after a failure: the photo stays public-but-hidden (counted) until it works', async () => {
    const { jobs, rows } = setup([photo()], { failCopy: 1 });
    await expect(jobs.photoVisibility({ userId: 'u1' })).rejects.toThrow('storage down');
    expect(rows[0].location).toBe('public');
    expect(await jobs.nightly()).toMatchObject({ publicHidden: 1 });
    await jobs.photoVisibility({ userId: 'u1' });
    expect(rows[0].location).toBe('private');
    expect(await jobs.nightly()).toMatchObject({ publicHidden: 0 });
  });

  it('moving back to public does not purge the CDN and uses a public key', async () => {
    const { jobs, calls, rows } = setup([
      photo({
        location: 'private',
        targetLocation: 'public',
        key1080: 'private-photos/x',
        key400: 'private-photos/y',
      }),
    ]);
    await jobs.photoVisibility({ userId: 'u1' });
    expect(rows[0].key1080).toMatch(/^photos\//);
    expect(calls.purged).toEqual([]);
  });

  it('the nightly check publishes the public-hidden gauge', async () => {
    const { jobs, calls } = setup([photo()]);
    await jobs.nightly();
    expect(
      calls.gauges.some((g) => g[0] === 'vouch_profile_privacy_public_hidden_photos' && g[3] === 1),
    ).toBe(true);
  });
});
