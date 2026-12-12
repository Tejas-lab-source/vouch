// @ts-check
import { JOBS, PIPELINES } from '@vouch/contracts';
import { describe, expect, it } from 'vitest';
import { createHandTunedRanker } from '../../../src/modules/discovery/adapters/ranker/hand-tuned.js';
import {
  CANDIDATE_FILTERS,
  makeBuildDeck,
  SCORERS,
} from '../../../src/modules/discovery/application/build-deck.js';
import { makeNextCards } from '../../../src/modules/discovery/application/next-cards.js';
import modules from '../../../src/modules/index.js';
import { createPipelines } from '../../../src/platform/pipelines.js';

const logger = /** @type {any} */ ({
  warn() {},
  info() {},
  error() {},
  debug() {},
  child() {
    return logger;
  },
});
const now = new Date('2026-12-10T10:00:00Z');
const clock = { now: () => now };

/** @param {string} userId */
const person = (userId) => ({
  userId,
  collegeId: 'c1',
  clusterId: 'k1',
  gender: 0,
  interestedIn: [0, 1, 2],
  age: 21,
  minAge: 18,
  maxAge: 30,
  interests: [101],
  lookingFor: 'long_term',
  drinking: null,
  smoking: null,
  workout: null,
  diet: null,
  languages: [],
  course: null,
  dealbreakers: [],
  relationshipStyle: null,
  approvedPhotos: 3,
  lastActiveAt: now,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  onlyMyCollege: false,
});

const settings = /** @type {any} */ ({
  weightBase: 0.25,
  weightRecency: 0.35,
  weightCompleteness: 0.15,
  weightNewUser: 0.25,
  weightIntent: 0.2,
  weightInterests: 0.2,
  weightLifestyle: 0.1,
  weightLanguage: 0.05,
  weightStyle: 0.1,
  weightRelevance: 0.5,
  weightCf: 0.3,
  maxNewUsersTop10: 3,
  maxPhotos: 6,
  newUserDays: 14,
  explorationRate: 0.2,
});

/**
 * A build with the real pipelines (as contracted) and the real ranker; the extra scorers and
 * filters are the failures under test.
 * @param {{ scorers?: any[], filters?: any[], flags?: Record<string, boolean>, taste?: any, cf?: any, experiments?: any }} [options]
 */
function setup({ scorers = [], filters = [], flags = {}, taste, cf, experiments } = {}) {
  const pipelines = createPipelines({ logger });
  for (const name of [CANDIDATE_FILTERS, SCORERS]) {
    const def = Object.entries(PIPELINES).find(([n]) => n === name)?.[1];
    pipelines.define(name, { failClosed: def?.failClosed, stepTimeoutMs: def?.stepTimeoutMs });
  }
  pipelines.contribute(SCORERS, {
    id: 'discovery.recency',
    order: 1,
    run: ({ candidate }) => ({ score: candidate.userId === 'best' ? 1 : 0.3, reason: 'test' }),
  });
  for (const step of scorers) pipelines.contribute(SCORERS, step);
  for (const step of filters) pipelines.contribute(CANDIDATE_FILTERS, step);
  /** @type {{ ids: string[] } | null} */
  let written = null;
  const candidates = ['best', 'b', 'c', 'd', 'e'].map(person);
  const build = makeBuildDeck(
    /** @type {any} */ ({
      source: {
        viewer: async (/** @type {string} */ id) => ({ ...person(id) }),
        candidates: async () => candidates,
      },
      decks: {
        write: async (/** @type {string} */ _u, /** @type {string[]} */ ids) => {
          written = { ids };
        },
        drop: async () => {},
      },
      ranker: createHandTunedRanker(settings),
      pipelines,
      exposure: { prefetch: async () => {} },
      clock,
      logger,
      flags: {
        isEnabledOr: async (
          /** @type {string} */ key,
          /** @type {unknown} */ _s,
          /** @type {boolean} */ d,
        ) => new Map(Object.entries(flags)).get(key) ?? d,
      },
      settings,
      tasteApi: taste,
      cfApi: cf,
      experimentsApi: experiments,
      metrics: { observe() {} },
    }),
  );
  return { build, written: () => written };
}

describe('failures never break a deck build or serve unchecked cards (Phase 17, Stage 5)', () => {
  it('a scorer that throws is skipped; the deck is built from the others', async () => {
    const { build, written } = setup({
      scorers: [
        {
          id: 'test.boom',
          order: 2,
          run: () => {
            throw new Error('scorer bug');
          },
        },
      ],
    });
    expect(await build({ userId: 'viewer', reason: 'initial' })).toMatchObject({ built: true });
    expect(written()?.ids[0]).toBe('best');
  });

  it('a scorer that hangs is timed out and skipped (50 ms contract; the build still finishes)', async () => {
    const { build, written } = setup({
      scorers: [{ id: 'test.hang', order: 2, timeoutMs: 10, run: () => new Promise(() => {}) }],
    });
    const started = Date.now();
    expect(await build({ userId: 'viewer', reason: 'initial' })).toMatchObject({ built: true });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(written()?.ids).toContain('best');
  });

  it('a scorer returning rubbish does not break the build or put anyone out of the deck', async () => {
    const { build, written } = setup({
      scorers: [{ id: 'test.nan', order: 2, run: () => ({ score: Number.NaN, reason: 'bad' }) }],
    });
    await build({ userId: 'viewer', reason: 'initial' });
    expect(written()?.ids.length).toBe(5);
  });

  it('the learning, collaborative-filtering and experiment dependencies failing leaves the deck as R3', async () => {
    const failing = {
      forBuild: async () => {
        throw new Error('redis down');
      },
      release: () => {},
    };
    const { build, written } = setup({
      taste: failing,
      cf: failing,
      experiments: {
        variantFor: async () => {
          throw new Error('db down');
        },
      },
    });
    expect(await build({ userId: 'viewer', reason: 'initial' })).toMatchObject({ built: true });
    expect(written()?.ids[0]).toBe('best');
  });

  it('a filter step that throws is skipped (the SQL candidate query and the read path still apply the safety rules)', async () => {
    const { build, written } = setup({
      filters: [
        {
          id: 'test.filter',
          order: 99,
          run: () => {
            throw new Error('filter bug');
          },
        },
      ],
    });
    expect(await build({ userId: 'viewer', reason: 'initial' })).toMatchObject({ built: true });
    expect(written()?.ids.length).toBe(5);
  });

  it('with the ranking kill switch off, the deck is the pre-Phase-17 ranking and the experiment is not read', async () => {
    let asked = 0;
    const { build, written } = setup({
      flags: { 'recs.ranking.v1': false },
      experiments: {
        variantFor: async () => {
          asked += 1;
          return null;
        },
      },
    });
    await build({ userId: 'viewer', reason: 'initial' });
    expect(asked).toBe(0);
    expect(written()?.ids[0]).toBe('best');
  });

  it('an experiment variant can turn learning and cf off for its students only', async () => {
    /** @type {string[]} */
    const called = [];
    const spy = (/** @type {string} */ name) => ({
      forBuild: async () => {
        called.push(name);
        return false;
      },
      release: () => {},
    });
    const variant = (/** @type {any} */ config) => ({
      variantFor: async () => ({ variant: 'x', config, overrides: {} }),
    });
    await setup({ taste: spy('taste'), cf: spy('cf'), experiments: variant({}) }).build({
      userId: 'viewer',
      reason: 'initial',
    });
    await setup({
      taste: spy('taste2'),
      cf: spy('cf2'),
      experiments: variant({ learning: false, cf: false }),
    }).build({ userId: 'viewer', reason: 'initial' });
    expect(called).toEqual(['taste', 'cf']);
  });
});

describe('the read path fails closed (Phase 17, Stage 5)', () => {
  /** @param {{ blocked?: () => Promise<Set<string>>, check?: () => Promise<any> }} overrides */
  function reader(overrides) {
    const ids = ['a', 'b', 'c'];
    let popped = 0;
    return makeNextCards(
      /** @type {any} */ ({
        useCase: (/** @type {string} */ _n, /** @type {any} */ fn) => fn,
        uow: { run: async (/** @type {any} */ fn) => fn({ emit: async () => {} }) },
        source: {
          viewer: async () => person('viewer'),
          clusterPool: async () => ids.map(person),
          // The one read-time safety statement: 'c' is banned, so it is not returned.
          readCheck:
            overrides.check ??
            (async () => ({
              viewerActive: true,
              allowed: new Map([
                ['a', 'a'],
                ['b', 'b'],
              ]),
            })),
        },
        decks: {
          pop: async () => (popped++ === 0 ? ids : []),
          popWithVersion: async () => ({ ids: popped++ === 0 ? ids : [], version: 0 }),
          drop: async () => {},
          remaining: async () => 50,
          markServed: async () => {},
          countExposure: async () => {},
          positions: async () => null,
          wasServed: async () => false,
        },
        safety: {
          blockPolicy: { blockedAmong: overrides.blocked ?? (async () => new Set(['b'])) },
        },
        profiles: {
          getCardsFor: async (/** @type {string} */ _viewer, /** @type {string[]} */ allowed) =>
            allowed.map((userId) => ({ userId })),
        },
        builds: { enqueueBuild: async () => {} },
        clock,
        logger,
        ranker: createHandTunedRanker(settings),
        coldScorers: [],
      }),
    );
  }

  it('blocked and banned people are dropped at read time', async () => {
    const api = reader({});
    const out = await api.nextCards('viewer');
    expect(out.cards.map((c) => c.userId)).toEqual(['a']);
  });

  it('when the block check fails, no unchecked card is served', async () => {
    const api = reader({
      blocked: async () => {
        throw new Error('safety down');
      },
    });
    const out = await api.nextCards('viewer').catch(() => ({ cards: [] }));
    expect(out.cards).toEqual([]);
  });

  it('when the safety statement fails, no unchecked card is served', async () => {
    const api = reader({
      check: async () => {
        throw new Error('safety down');
      },
    });
    const out = await api.nextCards('viewer').catch(() => ({ cards: [] }));
    expect(out.cards).toEqual([]);
  });

  it('a card the statement did not return is never shown, even if the card cache has it', async () => {
    const api = reader({
      check: async () => ({ viewerActive: true, allowed: new Map([['a', 'a']]) }),
      blocked: async () => new Set(),
    });
    const out = await api.nextCards('viewer');
    expect(out.cards.map((c) => c.userId)).toEqual(['a']);
  });

  it('an inactive viewer gets PROFILE_INCOMPLETE and no cards', async () => {
    const api = reader({ check: async () => ({ viewerActive: false, allowed: new Map() }) });
    await expect(api.nextCards('viewer')).rejects.toMatchObject({ code: 'PROFILE_INCOMPLETE' });
  });
});

describe('jobs', () => {
  it('every scheduled job runs where its handler is registered (the schedule and the handler agree on the queue)', () => {
    const contract = new Map(Object.entries(JOBS));
    /** @type {string[]} */
    const wrong = [];
    for (const module of modules) {
      const handlers = new Map(Object.entries(module.jobs?.handlers ?? {}));
      for (const { job } of module.schedules ?? []) {
        // As the job runner schedules (unknown jobs go to bulk) and the registry registers.
        const scheduled = contract.get(job)?.queue ?? 'bulk';
        const handled = contract.get(job)?.queue ?? module.jobs?.queue;
        if (!handlers.has(job) || scheduled !== handled) wrong.push(job);
      }
    }
    expect(wrong).toEqual([]);
  });
});
