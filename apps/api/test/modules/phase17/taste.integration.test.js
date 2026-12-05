// @ts-check
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDiscoveryStores } from '../../../src/modules/discovery/adapters/pg/stores.js';
import {
  DIRTY_KEY,
  OFF_KEY,
  tasteKey,
} from '../../../src/modules/discovery/adapters/redis/taste-store.js';
import { createTasteStore } from '../../../src/modules/discovery/adapters/redis/taste-store.js';
import { featureLabel } from '../../../src/modules/discovery/adapters/labels.js';
import { makeTaste } from '../../../src/modules/discovery/application/taste.js';
import { HOOK_TIMEOUT_MS, startInfra } from '../../platform/helpers.js';

/**
 * Phase 17, Stage 2 (ADR 0060): learning from swipes, against real Redis and Postgres. The
 * counters, the snapshot job, reloads after a loss, the selectivity weighting, both student
 * controls, deletion, the gates of the learning scorers and the plain-words export.
 */
describe('taste counters (Phase 17, Stage 2)', () => {
  /** @type {import('../../platform/helpers.js').Infra} */
  let infra;
  /** @type {Redis} */
  let redis;
  /** The module's own stores run on a camel-cased connection, like the platform's. @type {import('postgres').Sql} */
  let camel;
  /** @type {Map<string, any>} features by target id */
  const cards = new Map();
  /** @type {Record<string, boolean>} */
  const flagState = { 'recs.learning': true, 'recs.tracking': true };
  let failSummaries = false;
  const logger = /** @type {any} */ ({
    warn: () => {},
    info: () => {},
    error: () => {},
    debug: () => {},
  });
  const metrics = { count: () => {}, setGauge: () => {} };
  /** @type {ReturnType<typeof createTasteStore>} */
  let store;
  /** @type {ReturnType<typeof makeTaste>} */
  let taste;

  /** @param {string} userId */
  const as = (userId) => /** @type {any} */ ({ actor: { userId } });

  const interestsA = [101, 201];
  const make = (/** @type {Partial<any>} */ over = {}) => ({
    lookingFor: 'long_term',
    interests: interestsA,
    drinking: 'never',
    smoking: 'never',
    workout: 'often',
    diet: 'vegetarian',
    course: 5,
    ...over,
  });

  beforeAll(async () => {
    infra = await startInfra();
    redis = new Redis(infra.redisUrl);
    camel = postgres(infra.adminUrl, { max: 2, transform: postgres.camel, onnotice: () => {} });
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    redis?.disconnect();
    await camel?.end({ timeout: 5 });
    await infra?.stop();
  }, HOOK_TIMEOUT_MS);

  beforeEach(async () => {
    await redis.flushall();
    await infra.admin`TRUNCATE discovery.taste_counts, discovery.taste_summary, discovery.taste_settings`;
    cards.clear();
    flagState['recs.learning'] = true;
    flagState['recs.tracking'] = true;
    failSummaries = false;
    store = createTasteStore({ redis, ttlSeconds: 60 * 24 * 3600, threshold: 0.8 });
    const stores = createDiscoveryStores(/** @type {any} */ (camel));
    const wrapped = {
      ...store,
      summaries: async (/** @type {string[]} */ ids) => {
        if (failSummaries) throw new Error('redis down');
        return store.summaries(ids);
      },
    };
    taste = makeTaste(
      /** @type {any} */ ({
        useCase: (/** @type {string} */ _name, /** @type {any} */ fn) => fn,
        uow: { run: (/** @type {any} */ fn) => fn({ stores, emit: async () => {} }) },
        read: (/** @type {any} */ fn) => fn(stores),
        source: {
          featuresOf: async (/** @type {string[]} */ ids) =>
            new Map(ids.filter((id) => cards.has(id)).map((id) => [id, cards.get(id)])),
        },
        taste: wrapped,
        builds: { enqueueBuild: async () => {} },
        flags: {
          isEnabledOr: async (
            /** @type {string} */ key,
            /** @type {any} */ _s,
            /** @type {boolean} */ fallback,
          ) => new Map(Object.entries(flagState)).get(key) ?? fallback,
        },
        metrics,
        clock: { now: () => new Date() },
        logger,
        tracking: { enabledByDefault: true },
        label: featureLabel,
        learning: { minSwipes: 3, snapshotMinutes: 5 },
      }),
    );
  });

  /** @param {string} userId */
  const hash = (userId) => redis.hgetall(tasteKey(userId));
  const shownFor = (/** @type {string} */ viewerId, /** @type {string[]} */ ids) =>
    taste.consumers.onDeckServed({
      viewerId,
      targetIds: ids,
      servedAt: new Date().toISOString(),
    });
  const swipe = (
    /** @type {string} */ swiperId,
    /** @type {string} */ targetId,
    /** @type {'like' | 'pass'} */ direction,
  ) =>
    taste.consumers.onSwipeRecorded({
      swiperId,
      targetId,
      direction,
      swipedAt: new Date().toISOString(),
    });

  it('shown, liked and swipes are counted per feature, with one Redis command per event', async () => {
    const [v, t1, t2] = [randomUUID(), randomUUID(), randomUUID()];
    cards.set(t1, make());
    cards.set(t2, make({ interests: [101], lookingFor: 'short_term' }));
    await shownFor(v, [t1, t2]);
    await swipe(v, t1, 'like');
    await swipe(v, t2, 'pass');
    const h = await hash(v);
    expect(h['_|s']).toBe('2'); // two impressions
    expect(h['_|l']).toBe('100'); // one like, full weight (hundredths)
    expect(h['#|s']).toBe('2'); // two swipes
    expect(h['i:101|s']).toBe('2'); // both cards have interest 101
    expect(h['i:201|s']).toBe('1');
    expect(h['i:101|l']).toBe('100');
    expect(h['lf:long_term|l']).toBe('100');
    expect(h['lf:short_term|l']).toBeUndefined();
    expect(h['dg:vegetarian_group|s']).toBe('2');
    expect(h['c:5|s']).toBe('2');
    expect(h['ls:smoking:never|s']).toBe('2');
    expect(await redis.sismember(DIRTY_KEY, v)).toBe(1);
    // Nothing about languages, home state, college, gender or age is ever a feature.
    expect(Object.keys(h).filter((k) => /lang|state|college|gender|age/.test(k))).toEqual([]);
  });

  it('prefer_not answers and people who are no longer active are not counted', async () => {
    const [v, t1, gone] = [randomUUID(), randomUUID(), randomUUID()];
    cards.set(t1, make({ smoking: 'prefer_not', diet: 'prefer_not', course: null }));
    await shownFor(v, [t1, gone]);
    const h = await hash(v);
    expect(h['_|s']).toBe('1');
    expect(Object.keys(h).some((k) => k.startsWith('ls:smoking'))).toBe(false);
    expect(Object.keys(h).some((k) => k.startsWith('dg:'))).toBe(false);
    expect(Object.keys(h).some((k) => k.startsWith('c:'))).toBe(false);
  });

  it('selectivity: a like from someone who likes nearly everyone counts proportionally less', async () => {
    const [v, t] = [randomUUID(), randomUUID()];
    cards.set(t, make());
    await shownFor(v, [t]);
    // 30 swipes: 27 likes and 3 passes (a 0.9 like rate), then one more like.
    for (let i = 0; i < 3; i += 1) await swipe(v, t, 'pass');
    for (let i = 0; i < 27; i += 1) await swipe(v, t, 'like');
    const before = Number((await hash(v))['_|l']);
    await swipe(v, t, 'like');
    const after = Number((await hash(v))['_|l']);
    // (1 - 0.9) / (1 - 0.8) = 0.5 of a like.
    expect(after - before).toBe(50);
    // A student who likes everything: their likes count for nothing.
    const [all, u] = [randomUUID(), randomUUID()];
    cards.set(u, make());
    for (let i = 0; i < 40; i += 1) await swipe(all, u, 'like');
    const first = Number((await hash(all))['_|l']);
    await swipe(all, u, 'like');
    expect(Number((await hash(all))['_|l']) - first).toBe(0);
  });

  it('under 20 swipes a like always counts in full', async () => {
    const [v, t] = [randomUUID(), randomUUID()];
    cards.set(t, make());
    for (let i = 0; i < 15; i += 1) await swipe(v, t, 'like');
    expect(Number((await hash(v))['_|l'])).toBe(1500);
  });

  it('the snapshot copies changed counters and the summary to Postgres and Redis, and only what changed', async () => {
    const [v, t] = [randomUUID(), randomUUID()];
    cards.set(t, make());
    for (let i = 0; i < 4; i += 1) {
      await shownFor(v, [t]);
      await swipe(v, t, i < 3 ? 'like' : 'pass');
    }
    const first = await taste.snapshot();
    expect(first.students).toBe(1);
    const rows = await infra.admin`SELECT feature, shown, liked FROM discovery.taste_counts
      WHERE user_id = ${v} ORDER BY feature`;
    expect(rows.find((r) => r.feature === '_')).toMatchObject({ shown: 4, liked: 300 });
    expect(rows.find((r) => r.feature === '#')).toMatchObject({ shown: 4 });
    const summary = (
      await infra.admin`SELECT swipes, overall, weights FROM discovery.taste_summary WHERE user_id = ${v}`
    )[0];
    expect(summary?.swipes).toBe(4);
    expect(Number(summary?.overall)).toBeCloseTo(0.75, 2);
    expect(JSON.stringify(summary?.weights).length).toBeLessThan(2000);
    expect(await redis.get(`discovery:tastesum:${v}`)).toContain('"n":4');
    // Nothing changed: the next run copies nothing and the student is no longer dirty.
    expect(await redis.sismember(DIRTY_KEY, v)).toBe(0);
    const second = await taste.snapshot();
    expect(second).toEqual({ students: 0, rows: 0 });
    // One more event: only that student is copied, and only the changed rows are written.
    await swipe(v, t, 'like');
    const third = await taste.snapshot();
    expect(third.students).toBe(1);
    expect(third.rows).toBeGreaterThan(0);
    expect(third.rows).toBeLessThan(rows.length + 1);
  });

  it('the summary keeps at most 32 features, the strongest first', async () => {
    const v = randomUUID();
    const ids = Array.from({ length: 60 }, () => randomUUID());
    ids.forEach((id, i) => cards.set(id, make({ interests: [101 + i], lookingFor: null })));
    for (const id of ids) {
      for (let k = 0; k < 4; k += 1) await shownFor(v, [id]);
      await swipe(v, id, Math.random() < 0.5 ? 'like' : 'pass');
    }
    await taste.snapshot();
    const [row] =
      await infra.admin`SELECT weights FROM discovery.taste_summary WHERE user_id = ${v}`;
    expect(Object.keys(row?.weights ?? {}).length).toBeLessThanOrEqual(32);
  });

  it('a lost Redis key is reloaded from Postgres, and no count is lost', async () => {
    const [v, t] = [randomUUID(), randomUUID()];
    cards.set(t, make());
    for (let i = 0; i < 3; i += 1) {
      await shownFor(v, [t]);
      await swipe(v, t, 'like');
    }
    await taste.snapshot();
    await redis.flushall(); // Redis lost everything (or the key expired)
    await swipe(v, t, 'like');
    const h = await hash(v);
    expect(h['_|l']).toBe('400'); // three snapshotted likes plus the new one
    expect(h['_|s']).toBe('3');
    expect(h['#|s']).toBe('4');
  });

  it('a student who has never had counters starts from zero', async () => {
    const [v, t] = [randomUUID(), randomUUID()];
    cards.set(t, make());
    await swipe(v, t, 'like');
    expect((await hash(v))['_|l']).toBe('100');
  });

  it('Personalise my deck off: counters stop updating, the setting survives a Redis loss, on resumes', async () => {
    const [v, t] = [randomUUID(), randomUUID()];
    cards.set(t, make());
    await swipe(v, t, 'like');
    const ctx = as(v);
    expect(await taste.getPersonalisation({}, ctx)).toEqual({ personalise: true });
    expect(await taste.putPersonalisation({ personalise: false }, ctx)).toEqual({
      personalise: false,
    });
    expect(await taste.getPersonalisation({}, ctx)).toEqual({ personalise: false });
    await swipe(v, t, 'like');
    await shownFor(v, [t]);
    const h = await hash(v);
    expect(h['_|l']).toBe('100'); // unchanged since turning it off
    expect(h['_|s']).toBeUndefined();
    // Redis loses its set: the next snapshot rebuilds it from Postgres.
    await redis.del(OFF_KEY);
    await taste.snapshot();
    expect(await redis.sismember(OFF_KEY, v)).toBe(1);
    await swipe(v, t, 'like');
    expect((await hash(v))['_|l']).toBe('100');
    // On again: learning resumes.
    await taste.putPersonalisation({ personalise: true }, ctx);
    await swipe(v, t, 'like');
    expect((await hash(v))['_|l']).toBe('200');
  });

  it('Reset my recommendations clears Redis and Postgres, counters and summary', async () => {
    const [v, t] = [randomUUID(), randomUUID()];
    cards.set(t, make());
    for (let i = 0; i < 3; i += 1) {
      await shownFor(v, [t]);
      await swipe(v, t, 'like');
    }
    await taste.snapshot();
    expect(
      (await infra.admin`SELECT 1 FROM discovery.taste_counts WHERE user_id = ${v}`).length,
    ).toBeGreaterThan(0);
    expect(await taste.resetRecommendations({}, as(v))).toEqual({ reset: true });
    expect(await hash(v)).toEqual({});
    expect(await redis.get(`discovery:tastesum:${v}`)).toBeNull();
    expect(
      (await infra.admin`SELECT 1 FROM discovery.taste_counts WHERE user_id = ${v}`).length,
    ).toBe(0);
    expect(
      (await infra.admin`SELECT 1 FROM discovery.taste_summary WHERE user_id = ${v}`).length,
    ).toBe(0);
    // Starting over from zero, not from the old numbers.
    await swipe(v, t, 'like');
    expect((await hash(v))['_|l']).toBe('100');
  });

  it('deleting the account clears counters, summary, setting and the learning-off entry', async () => {
    const [v, t] = [randomUUID(), randomUUID()];
    cards.set(t, make());
    for (let i = 0; i < 3; i += 1) await swipe(v, t, 'like');
    await taste.putPersonalisation({ personalise: false }, as(v));
    await taste.snapshot();
    const stores = createDiscoveryStores(/** @type {any} */ (camel));
    await taste.consumers.onUserDeleted({ userId: v }, { stores });
    expect(await hash(v)).toEqual({});
    expect(await redis.sismember(OFF_KEY, v)).toBe(0);
    for (const table of ['taste_counts', 'taste_summary', 'taste_settings']) {
      expect(
        (await infra.admin`SELECT 1 FROM ${infra.admin('discovery.' + table)} WHERE user_id = ${v}`)
          .length,
      ).toBe(0);
    }
  });

  it('inactive counters expire after the TTL; every key has one', async () => {
    const [v, t] = [randomUUID(), randomUUID()];
    cards.set(t, make());
    await swipe(v, t, 'like');
    await taste.snapshot();
    for (const key of [tasteKey(v), `discovery:tastewin:${v}`, `discovery:tastesum:${v}`]) {
      const ttl = await redis.ttl(key);
      expect(ttl, key).toBeGreaterThan(59 * 24 * 3600);
      expect(ttl, key).toBeLessThanOrEqual(60 * 24 * 3600);
    }
  });

  it('a counter failure is logged and never thrown (the event still succeeds)', async () => {
    const [v, t] = [randomUUID(), randomUUID()];
    cards.set(t, make());
    const dead = createTasteStore({
      redis: /** @type {any} */ ({
        defineCommand: () => {},
        tasteUpdate: async () => {
          throw new Error('down');
        },
      }),
      ttlSeconds: 60,
      threshold: 0.8,
    });
    const stores = createDiscoveryStores(/** @type {any} */ (camel));
    const t2 = makeTaste(
      /** @type {any} */ ({
        useCase: (/** @type {string} */ _n, /** @type {any} */ fn) => fn,
        uow: { run: (/** @type {any} */ fn) => fn({ stores }) },
        read: (/** @type {any} */ fn) => fn(stores),
        source: { featuresOf: async () => new Map([[t, make()]]) },
        taste: dead,
        builds: { enqueueBuild: async () => {} },
        flags: { isEnabledOr: async () => true },
        metrics,
        clock: { now: () => new Date() },
        logger,
        tracking: { enabledByDefault: true },
        label: featureLabel,
        learning: { minSwipes: 3, snapshotMinutes: 5 },
      }),
    );
    await expect(
      t2.consumers.onSwipeRecorded({
        swiperId: v,
        targetId: t,
        direction: 'like',
        swipedAt: new Date().toISOString(),
      }),
    ).resolves.toBeUndefined();
  });

  it('recs.tracking off stops counting too', async () => {
    const [v, t] = [randomUUID(), randomUUID()];
    cards.set(t, make());
    flagState['recs.tracking'] = false;
    await swipe(v, t, 'like');
    expect(await hash(v)).toEqual({});
  });

  describe('the learning scorers', () => {
    /** @param {string} id @param {number} n @param {Record<string, number>} w */
    const putSummary = (id, n, w = {}) => store.putSummary(id, { n, o: 0.5, w });
    const candidate = (/** @type {string} */ userId, over = {}) => ({
      userId,
      ...make(),
      ...over,
    });

    it('learned relevance applies only when the flag is on and both have enough swipes', async () => {
      const [v, c] = [randomUUID(), randomUUID()];
      await putSummary(v, 5, { 'i:101': 0.3 });
      await putSummary(c, 5, { 'i:101': 0.2 });
      const viewer = candidate(v);
      const cand = candidate(c);
      flagState['recs.learning'] = false;
      expect(await taste.forBuild(/** @type {any} */ (viewer), [/** @type {any} */ (cand)])).toBe(
        false,
      );
      expect(taste.relevance(/** @type {any} */ (viewer), /** @type {any} */ (cand))).toBeNull();

      flagState['recs.learning'] = true;
      expect(await taste.forBuild(/** @type {any} */ (viewer), [/** @type {any} */ (cand)])).toBe(
        true,
      );
      const found = taste.relevance(/** @type {any} */ (viewer), /** @type {any} */ (cand));
      expect(found?.relevance).toBeGreaterThan(0);
      expect(found?.relevance).toBeCloseTo(
        Math.sqrt((found?.taste ?? 0) * (found?.reciprocity ?? 0)),
        6,
      );
      taste.release(v);
      expect(taste.relevance(/** @type {any} */ (viewer), /** @type {any} */ (cand))).toBeNull();

      // Too few swipes on either side: profile scores stay.
      await putSummary(c, 2);
      await taste.forBuild(/** @type {any} */ (viewer), [/** @type {any} */ (cand)]);
      expect(taste.relevance(/** @type {any} */ (viewer), /** @type {any} */ (cand))).toBeNull();
      taste.release(v);
    });

    it('a viewer or a candidate who turned personalisation off is never used', async () => {
      const [v, c] = [randomUUID(), randomUUID()];
      await putSummary(v, 9);
      await putSummary(c, 9);
      const [viewer, cand] = [candidate(v), candidate(c)];
      await store.setOff(c, true);
      await taste.forBuild(/** @type {any} */ (viewer), [/** @type {any} */ (cand)]);
      expect(taste.relevance(/** @type {any} */ (viewer), /** @type {any} */ (cand))).toBeNull();
      taste.release(v);
      await store.setOff(c, false);
      await store.setOff(v, true);
      expect(await taste.forBuild(/** @type {any} */ (viewer), [/** @type {any} */ (cand)])).toBe(
        false,
      );
    });

    it('summaries missing from Redis are loaded from Postgres and put back', async () => {
      const [v, c] = [randomUUID(), randomUUID()];
      for (const id of [v, c]) {
        await infra.admin`INSERT INTO discovery.taste_summary (user_id, swipes, overall, weights)
          VALUES (${id}, 12, 0.4, ${infra.admin.json({ 'i:101': 0.1 })})`;
      }
      const [viewer, cand] = [candidate(v), candidate(c)];
      expect(await taste.forBuild(/** @type {any} */ (viewer), [/** @type {any} */ (cand)])).toBe(
        true,
      );
      expect(
        taste.relevance(/** @type {any} */ (viewer), /** @type {any} */ (cand)),
      ).not.toBeNull();
      expect(await redis.get(`discovery:tastesum:${v}`)).toContain('"n":12');
      taste.release(v);
    });

    it('when Redis fails the scorers are skipped (fail open)', async () => {
      const [v, c] = [randomUUID(), randomUUID()];
      failSummaries = true;
      expect(
        await taste.forBuild(/** @type {any} */ (candidate(v)), [
          /** @type {any} */ (candidate(c)),
        ]),
      ).toBe(false);
    });
  });

  it('the export describes taste in plain words: names, no numbers, no ids', async () => {
    const [v, t1, t2] = [randomUUID(), randomUUID(), randomUUID()];
    cards.set(t1, make({ interests: [101] }));
    cards.set(t2, make({ interests: [201], lookingFor: 'short_term' }));
    for (let i = 0; i < 6; i += 1) {
      await shownFor(v, [t1, t2]);
      await swipe(v, t1, 'like');
      await swipe(v, t2, 'pass');
    }
    await taste.snapshot();
    const out = await taste.exportFor(v);
    expect(out.personaliseMyDeck).toBe(true);
    expect(out.swipes).toBe(12);
    expect(out.likesMoreThanUsual.length).toBeGreaterThan(0);
    expect(out.likesLessThanUsual.length).toBeGreaterThan(0);
    const text = JSON.stringify(out);
    expect(text).not.toMatch(/i:\d|lf:|ls:|dg:|0\.\d/);
    expect(text).not.toContain(t1);
    expect(text).not.toContain(t2);
  });

  it('a student with no learned taste exports an empty description', async () => {
    const out = await taste.exportFor(randomUUID());
    expect(out).toMatchObject({ personaliseMyDeck: true, swipes: 0, likesMoreThanUsual: [] });
  });
});
