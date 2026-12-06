// @ts-check
import { describe, expect, it } from 'vitest';
import {
  BUILD_PRIORITY,
  DECK,
  deckTtlSeconds,
} from '../../../src/modules/discovery/domain/deck.js';
import { createBuildQueue } from '../../../src/modules/discovery/adapters/jobs/builds.js';
import { capabilitiesOf } from '../../../src/platform/registry.js';

describe('Phase 17, Stage 0: deck performance', () => {
  it('the serve role runs HTTP and sockets but no workers; worker runs only workers', () => {
    expect(capabilitiesOf('serve')).toEqual({ http: true, socket: true, workers: false });
    expect(capabilitiesOf('worker')).toEqual({ http: false, socket: false, workers: true });
  });

  it('a deck TTL is 24 hours plus or minus 2 hours, and covers the whole range', () => {
    expect(deckTtlSeconds(() => 0)).toBe(DECK.ttlSeconds - 2 * 3600);
    expect(deckTtlSeconds(() => 1)).toBe(DECK.ttlSeconds + 2 * 3600);
    expect(deckTtlSeconds(() => 0.5)).toBe(DECK.ttlSeconds);
    for (let i = 0; i < 200; i++) {
      const ttl = deckTtlSeconds();
      expect(ttl).toBeGreaterThanOrEqual(22 * 3600);
      expect(ttl).toBeLessThanOrEqual(26 * 3600);
    }
  });

  it('first and empty decks run before routine refills', () => {
    expect(BUILD_PRIORITY.initial).toBeLessThan(BUILD_PRIORITY.eligibility_changed);
    expect(BUILD_PRIORITY.eligibility_changed).toBeLessThan(BUILD_PRIORITY.refill);
  });

  it('builds are queued with their priority, and a waiting refill is promoted by a first-deck request', async () => {
    /** @type {any[]} */
    const added = [];
    /** @type {any[]} */
    const changed = [];
    const jobs = /** @type {any} */ ({
      add: async (/** @type {string} */ _n, /** @type {any} */ _p, /** @type {any} */ opts) => {
        added.push(opts);
        // The queue already holds a refill (priority 5) under the same id.
        return {
          opts: { priority: BUILD_PRIORITY.refill },
          changePriority: async (/** @type {any} */ o) => changed.push(o),
        };
      },
    });
    const builds = createBuildQueue({ jobs });
    await builds.enqueueBuild('u1', 'initial');
    expect(added[0]).toMatchObject({ jobId: 'deck-u1', priority: 1 });
    expect(changed).toEqual([{ priority: 1 }]);
    await builds.enqueueBuild('u1', 'refill');
    expect(changed).toHaveLength(1); // a refill never demotes or re-promotes
  });
});
