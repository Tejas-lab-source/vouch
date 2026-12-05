// @ts-check
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Redis } from 'ioredis';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDiscoveryStores } from '../../../src/modules/discovery/adapters/pg/stores.js';
import { createTasteStore } from '../../../src/modules/discovery/adapters/redis/taste-store.js';
import { makeCf } from '../../../src/modules/discovery/application/cf.js';
import { makeTaste } from '../../../src/modules/discovery/application/taste.js';
import { cfScore, modelUsable } from '../../../src/modules/discovery/domain/cf.js';
import { HOOK_TIMEOUT_MS, startInfra } from '../../platform/helpers.js';

const TRAINER = fileURLToPath(new URL('../../../../recs-trainer', import.meta.url));
const PYTHON = process.env.RECS_TRAINER_PYTHON ?? 'python3';
const hasPython =
  spawnSync(PYTHON, ['-c', 'import numpy, scipy, psycopg'], { stdio: 'ignore' }).status === 0;
const SLOW_MS = 240_000;

/** @param {string[]} args @param {Record<string, string>} [env] */
const python = (args, env = {}) =>
  execFileSync(PYTHON, args, {
    cwd: TRAINER,
    env: { ...process.env, PYTHONPATH: `${TRAINER}/src`, ...env },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: SLOW_MS,
  });

describe('domain: when a model may be used (Phase 17, Stage 3)', () => {
  const now = new Date('2026-12-10T00:00:00Z');
  const gates = { minUsers: 3000, minSwipes: 200_000, minLift: 0.05, maxAgeDays: 8, now };
  const good = {
    version: 3,
    trainedAt: new Date('2026-12-09T20:00:00Z'),
    users: 5000,
    swipes: 400_000,
    usable: true,
    metrics: { lift: 0.12 },
  };
  it('a good, recent model is usable', () =>
    expect(modelUsable(good, gates)).toEqual({ ok: true }));
  it.each([
    ['no model', null],
    ['not approved by the trainer', { ...good, usable: false }],
    ['too few students', { ...good, users: 2999 }],
    ['too few swipes', { ...good, swipes: 199_999 }],
    ['lift too small', { ...good, metrics: { lift: 0.049 } }],
    ['no lift recorded', { ...good, metrics: {} }],
    ['too old', { ...good, trainedAt: new Date('2026-11-30T00:00:00Z') }],
    ['trained in the future', { ...good, trainedAt: new Date('2027-01-01T00:00:00Z') }],
  ])('%s: not usable', (_name, model) => {
    expect(modelUsable(/** @type {any} */ (model), gates).ok).toBe(false);
  });

  it('the score is the geometric mean of both directions, clamped, and null without vectors', () => {
    const a = { vector: [1, 0], appeal: [1, 0] };
    const b = { vector: [0.5, 0.5], appeal: [0.5, 0.5] };
    expect(cfScore(a, b)).toBeCloseTo(Math.sqrt(0.5 * 0.5), 6);
    expect(cfScore(a, { vector: [0, 1], appeal: [0, 1] })).toBe(0);
    expect(cfScore({ vector: [9, 9], appeal: [9, 9] }, { vector: [9, 9], appeal: [9, 9] })).toBe(1);
    expect(cfScore(a, null)).toBeNull();
    expect(cfScore(undefined, b)).toBeNull();
  });
});

describe.skipIf(!hasPython)('the nightly trainer against Postgres (Phase 17, Stage 3)', () => {
  /** @type {import('../../platform/helpers.js').Infra} */
  let infra;
  /** @type {import('postgres').Sql} */
  let camel;
  /** @type {import('ioredis').Redis} */
  let redis;
  /** @type {Record<string, number>} */
  let groups = {};
  let trainerUrl = '';
  /** @type {any} */
  let trained;
  const flags = /** @type {Record<string, boolean>} */ ({ 'recs.cf': true, 'recs.tracking': true });
  let now = new Date();

  const logger = /** @type {any} */ ({ warn() {}, info() {}, error() {}, debug() {} });
  const metrics = { count() {}, setGauge() {} };
  /** @type {ReturnType<typeof makeCf>} */
  let cf;
  /** @type {ReturnType<typeof createTasteStore>} */
  let tasteStore;

  /** @param {Partial<{ minUsers: number, minSwipes: number, minLift: number, maxAgeDays: number }>} [gates] */
  const makeApi = (gates = {}) => {
    const stores = createDiscoveryStores(/** @type {any} */ (camel));
    return makeCf(
      /** @type {any} */ ({
        flags: {
          isEnabledOr: async (
            /** @type {string} */ key,
            /** @type {any} */ _s,
            /** @type {boolean} */ d,
          ) => new Map(Object.entries(flags)).get(key) ?? d,
        },
        read: (/** @type {any} */ fn) => fn(stores),
        clock: { now: () => now },
        logger,
        metrics,
        taste: tasteStore,
        cf: { minUsers: 100, minSwipes: 5000, minLift: 0.05, maxAgeDays: 8, ...gates },
      }),
    );
  };

  beforeAll(async () => {
    infra = await startInfra();
    camel = postgres(infra.adminUrl, { max: 2, transform: postgres.camel, onnotice: () => {} });
    redis = new Redis(infra.redisUrl);
    tasteStore = createTasteStore({ redis, ttlSeconds: 3600, threshold: 0.8 });
    await infra.admin`SELECT discovery.ensure_partitions(2)`;
    await infra.admin.unsafe(
      `CREATE ROLE trainer_login LOGIN PASSWORD 'trainer' IN ROLE vouch_recs_trainer`,
    );
    const url = new URL(infra.adminUrl);
    url.username = 'trainer_login';
    url.password = 'trainer';
    trainerUrl = url.toString();
    const seeded = python([
      '-m',
      'recs_trainer.synthetic',
      '--url',
      infra.adminUrl,
      '--users',
      '600',
      '--groups',
      '8',
      '--swipes',
      '120',
    ]);
    groups = JSON.parse(seeded).groups;
    // A student who turned personalisation off: their swipes are never learned from.
    const optedOut = Object.keys(groups)[0] ?? '';
    await infra.admin`INSERT INTO discovery.taste_settings (user_id, personalise) VALUES (${optedOut}, false)`;
    trained = JSON.parse(
      python(['-m', 'recs_trainer', 'train'], {
        RECS_TRAINER_DATABASE_URL: trainerUrl,
        RECS_R5_MIN_USERS: '100',
        RECS_R5_MIN_SWIPES: '5000',
        RECS_R5_MIN_LIFT: '0.05',
      }),
    );
    now = new Date();
    cf = makeApi();
  }, HOOK_TIMEOUT_MS + SLOW_MS);
  afterAll(async () => {
    redis?.disconnect();
    await camel?.end({ timeout: 5 });
    await infra?.stop();
  }, HOOK_TIMEOUT_MS);

  it('trains, beats R4 offline, and writes the model record and 32-number vectors', async () => {
    expect(trained.usable, trained.reason).toBe(true);
    expect(trained.version).toBe(1);
    const [model] = await infra.admin`SELECT * FROM discovery.cf_models WHERE version = 1`;
    expect(model).toMatchObject({ usable: true, dims: 32 });
    expect(model?.users).toBeGreaterThanOrEqual(500);
    expect(Number(model?.metrics.lift)).toBeGreaterThanOrEqual(0.05);
    expect(model?.metrics.recall10).toBeGreaterThan(model?.metrics.r4Recall10);
    const [row] = await infra.admin`SELECT count(*)::int AS n, min(array_length(vector, 1)) AS lo,
      max(array_length(vector, 1)) AS hi, min(array_length(appeal, 1)) AS alo
      FROM discovery.user_vectors WHERE model_version = 1`;
    expect(row?.n).toBeGreaterThanOrEqual(590);
    expect([row?.lo, row?.hi, row?.alo]).toEqual([32, 32, 32]);
  });

  it('the trainer role reads two views and writes two tables, and nothing else', async () => {
    const trainer = postgres(trainerUrl, { max: 1, onnotice: () => {} });
    try {
      await expect(trainer`SELECT count(*) FROM discovery.training_events_v`).resolves.toBeTruthy();
      await expect(
        trainer`SELECT count(*) FROM discovery.training_profiles_v`,
      ).resolves.toBeTruthy();
      for (const statement of [
        () => trainer`SELECT * FROM discovery.interactions LIMIT 1`,
        () => trainer`SELECT * FROM identity.users LIMIT 1`,
        () => trainer`SELECT * FROM profiles.profiles LIMIT 1`,
        () => trainer`SELECT * FROM discovery.taste_counts LIMIT 1`,
        () =>
          trainer`INSERT INTO discovery.taste_settings (user_id, personalise) VALUES (${randomUUID()}, false)`,
        () => trainer`DELETE FROM discovery.interactions`,
        () => trainer`UPDATE discovery.cf_models SET usable = false`,
        () => trainer`CREATE TABLE discovery.x (a int)`,
      ]) {
        await expect(statement()).rejects.toThrow(/permission denied/);
      }
    } finally {
      await trainer.end({ timeout: 5 });
    }
  });

  it('students who turned personalisation off are not in the training view', async () => {
    const [optedOut] = Object.keys(groups);
    const rows = await infra.admin`SELECT count(*)::int AS n FROM discovery.training_events_v
      WHERE user_id = ${optedOut ?? ''}`;
    expect(rows[0]?.n).toBe(0);
    const [raw] = await infra.admin`SELECT count(*)::int AS n FROM discovery.interactions
      WHERE user_id = ${optedOut ?? ''}`;
    expect(raw?.n).toBeGreaterThan(0);
    const vector =
      await infra.admin`SELECT 1 FROM discovery.user_vectors WHERE user_id = ${optedOut ?? ''}`;
    // Their swipes were not learned from; they can still have an appeal (others liked them).
    expect(vector.length).toBeLessThanOrEqual(1);
  });

  it('what the model learned is real: students in the same group score higher than others', async () => {
    const ids = Object.keys(groups).slice(0, 300);
    const rows = await camel`SELECT user_id, vector, appeal FROM discovery.user_vectors
      WHERE model_version = 1 AND user_id = ANY(${ids}::uuid[])`;
    const byId = new Map(rows.map((r) => [r.userId, /** @type {any} */ (r)]));
    let same = 0;
    let other = 0;
    let nSame = 0;
    let nOther = 0;
    for (const a of ids) {
      for (const b of ids) {
        if (a === b) continue;
        const score = cfScore(byId.get(a), byId.get(b));
        if (score === null) continue;
        // eslint-disable-next-line security/detect-object-injection -- test data keyed by id
        if (groups[a] === groups[b]) {
          same += score;
          nSame += 1;
        } else {
          other += score;
          nOther += 1;
        }
      }
    }
    expect(same / nSame).toBeGreaterThan((other / nOther) * 1.3);
  });

  it('the API uses the model only with the flag on and a usable, recent model', async () => {
    const ids = Object.keys(groups);
    const viewer = { userId: ids[1] ?? '' };
    const cands = [{ userId: ids[2] ?? '' }, { userId: ids[3] ?? '' }];
    const build = (/** @type {typeof cf} */ api) =>
      api.forBuild(/** @type {any} */ (viewer), /** @type {any} */ (cands));

    expect(await build(cf)).toBe(true);
    const found = cf.score(viewer, cands[0] ?? { userId: '' });
    expect(found).not.toBeNull();
    expect(found).toBeGreaterThanOrEqual(0);
    expect(found).toBeLessThanOrEqual(1);
    cf.release(viewer.userId);
    expect(cf.score(viewer, cands[0] ?? { userId: '' })).toBeNull();

    flags['recs.cf'] = false;
    expect(await build(makeApi())).toBe(false);
    flags['recs.cf'] = true;

    // Stricter gates than the model meets: off.
    expect(await build(makeApi({ minUsers: 10_000 }))).toBe(false);
    expect(await build(makeApi({ minSwipes: 10 ** 9 }))).toBe(false);
    expect(await build(makeApi({ minLift: 5 }))).toBe(false);
  });

  it('an old model is not used (the trainer stopped running); a student with no vectors is skipped', async () => {
    const ids = Object.keys(groups);
    const api = makeApi();
    now = new Date(Date.now() + 30 * 24 * 3600 * 1000);
    expect(await api.forBuild(/** @type {any} */ ({ userId: ids[1] }), [])).toBe(false);
    now = new Date();
    const fresh = makeApi();
    expect(await fresh.forBuild(/** @type {any} */ ({ userId: randomUUID() }), [])).toBe(false);
  });

  it('personalisation off removes a student from collaborative filtering', async () => {
    const ids = Object.keys(groups);
    const [viewer, cand] = [ids[5] ?? '', ids[6] ?? ''];
    const api = makeApi();
    await tasteStore.setOff(cand, true);
    expect(
      await api.forBuild(/** @type {any} */ ({ userId: viewer }), [
        /** @type {any} */ ({ userId: cand }),
      ]),
    ).toBe(true);
    expect(api.score({ userId: viewer }, { userId: cand })).toBeNull();
    api.release(viewer);
    await tasteStore.setOff(viewer, true);
    expect(await api.forBuild(/** @type {any} */ ({ userId: viewer }), [])).toBe(false);
    await tasteStore.setOff(viewer, false);
    await tasteStore.setOff(cand, false);
  });

  it('deleting a student removes their vectors; the export only says whether a profile is stored', async () => {
    const victim = Object.keys(groups)[10] ?? '';
    expect(await cf.exportFor(victim)).toEqual({ modelProfileStored: true });
    const stores = createDiscoveryStores(/** @type {any} */ (camel));
    const taste = makeTaste(
      /** @type {any} */ ({
        useCase: (/** @type {string} */ _n, /** @type {any} */ fn) => fn,
        uow: { run: (/** @type {any} */ fn) => fn({ stores }) },
        read: (/** @type {any} */ fn) => fn(stores),
        taste: tasteStore,
        learning: { minSwipes: 30, snapshotMinutes: 5 },
        metrics,
        logger,
      }),
    );
    await taste.consumers.onUserDeleted({ userId: victim }, { stores });
    expect(await cf.exportFor(victim)).toEqual({ modelProfileStored: false });
    const rows = await infra.admin`SELECT 1 FROM discovery.user_vectors WHERE user_id = ${victim}`;
    expect(rows.length).toBe(0);
  });

  it('a second run with nothing to learn from is recorded as not usable and writes no vectors', async () => {
    // Raise the gates beyond the data: the record says why, and the old model stays current.
    const out = JSON.parse(
      python(['-m', 'recs_trainer', 'train'], {
        RECS_TRAINER_DATABASE_URL: trainerUrl,
        RECS_R5_MIN_USERS: '100000',
      }),
    );
    expect(out.usable).toBe(false);
    expect(out.reason).toMatch(/not enough data/);
    const [model] =
      await infra.admin`SELECT usable, reason FROM discovery.cf_models WHERE version = ${out.version}`;
    expect(model?.usable).toBe(false);
    const vectors =
      await infra.admin`SELECT 1 FROM discovery.user_vectors WHERE model_version = ${out.version}`;
    expect(vectors.length).toBe(0);
    // The newest *approved* model is still version 1.
    const [latest] =
      await infra.admin`SELECT version FROM discovery.cf_models WHERE usable ORDER BY version DESC LIMIT 1`;
    expect(latest?.version).toBe(1);
  });
});
