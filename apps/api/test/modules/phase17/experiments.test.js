// @ts-check
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDiscoveryStores } from '../../../src/modules/discovery/adapters/pg/stores.js';
import { createHandTunedRanker } from '../../../src/modules/discovery/adapters/ranker/hand-tuned.js';
import { makeExperiments } from '../../../src/modules/discovery/application/experiments.js';
import {
  bucketOf,
  configProblem,
  pickVariant,
  rankerOverrides,
  variantsProblem,
} from '../../../src/modules/discovery/domain/experiments.js';
import {
  dailyMetrics,
  fairnessReport,
  gini,
  ratios,
  topShare,
} from '../../../src/modules/discovery/domain/metrics.js';
import { HOOK_TIMEOUT_MS, startInfra } from '../../platform/helpers.js';

const STAFF = randomUUID();
const control = { key: 'control', weight: 50, config: {} };
const more = { key: 'more_interests', weight: 50, config: { weightInterests: 0.6 } };

describe('domain: experiments (Phase 17, Stage 4)', () => {
  it('accepts a control plus one changed variant', () =>
    expect(variantsProblem([control, more])).toBeNull());

  it.each([
    ['one variant only', [control]],
    ['control is not first', [more, control]],
    ['control changes something', [{ ...control, config: { weightCf: 1 } }, more]],
    ['weights do not add up', [control, { ...more, weight: 40 }]],
    ['duplicate keys', [control, { ...control, key: 'control' }]],
    ['bad key', [control, { ...more, key: 'Bad Key' }]],
    ['a filter is not a ranker setting', [control, { ...more, config: { sameCollege: false } }]],
    ['weight too high', [control, { ...more, config: { weightInterests: 5 } }]],
    ['exploration too high', [control, { ...more, config: { explorationRate: 0.9 } }]],
    ['learning can only be turned off', [control, { ...more, config: { learning: true } }]],
  ])('refuses: %s', (_name, variants) => {
    expect(variantsProblem(/** @type {any} */ (variants))).toEqual(expect.any(String));
  });

  it('config can only hold ranker settings', () => {
    expect(configProblem({ weightRecency: 0.5, explorationRate: 0.1, cf: false })).toBeNull();
    for (const key of ['dealbreakers', 'safety', 'sameCollege', 'reciprocity', 'blocks'])
      expect(configProblem({ [key]: 1 })).toEqual(expect.any(String));
  });

  it('the bucket is stable per student and salt, and independent across salts', () => {
    const id = randomUUID();
    expect(bucketOf('s1', id)).toBe(bucketOf('s1', id));
    const ids = Array.from({ length: 2000 }, () => randomUUID());
    const same = ids.filter((u) => bucketOf('s1', u) < 5000 === bucketOf('s2', u) < 5000).length;
    expect(same).toBeGreaterThan(850); // about half agree if independent
    expect(same).toBeLessThan(1150);
  });

  it('a 50/50 split puts about half in each variant, a 90/10 split about 10%', () => {
    const ids = Array.from({ length: 5000 }, () => randomUUID());
    const half = ids.filter(
      (u) => pickVariant([control, more], bucketOf('x', u)).key === 'control',
    );
    expect(half.length / ids.length).toBeGreaterThan(0.47);
    expect(half.length / ids.length).toBeLessThan(0.53);
    const small = ids.filter(
      (u) =>
        pickVariant(
          [
            { ...control, weight: 90 },
            { ...more, weight: 10 },
          ],
          bucketOf('x', u),
        ).key === 'more_interests',
    );
    expect(small.length / ids.length).toBeGreaterThan(0.08);
    expect(small.length / ids.length).toBeLessThan(0.12);
  });

  it('the split boundaries are exact: 50% takes buckets 0 to 4999', () => {
    expect(pickVariant([control, more], 0).key).toBe('control');
    expect(pickVariant([control, more], 4999).key).toBe('control');
    expect(pickVariant([control, more], 5000).key).toBe('more_interests');
    expect(pickVariant([control, more], 9999).key).toBe('more_interests');
  });

  it('only numbers become ranker overrides', () =>
    expect(rankerOverrides({ weightInterests: 0.6, explorationRate: 0.1, cf: false })).toEqual({
      weightInterests: 0.6,
      explorationRate: 0.1,
    }));

  it('the ranker applies overrides to this build only', () => {
    const settings = /** @type {any} */ ({
      weightBase: 0,
      weightRecency: 1,
      weightCompleteness: 0,
      weightNewUser: 0,
      maxNewUsersTop10: 3,
      weightInterests: 0,
    });
    const ranker = createHandTunedRanker(settings);
    const mk = (
      /** @type {string} */ id,
      /** @type {number} */ recency,
      /** @type {number} */ interests,
    ) => ({
      candidate: { userId: id },
      scores: new Map([
        ['discovery.recency', { score: recency, reason: '' }],
        ['discovery.interests', { score: interests, reason: '' }],
      ]),
    });
    const scored = [mk('a', 1, 0), mk('b', 0.5, 1)];
    expect(ranker.rank(/** @type {any} */ (scored), {}).map((r) => r.userId)).toEqual(['a', 'b']);
    expect(
      ranker
        .rank(/** @type {any} */ (scored), { overrides: { weightRecency: 0, weightInterests: 1 } })
        .map((r) => r.userId),
    ).toEqual(['b', 'a']);
    expect(ranker.rank(/** @type {any} */ (scored), {}).map((r) => r.userId)).toEqual(['a', 'b']);
  });
});

describe('domain: metrics and the fairness report (Phase 17, Stage 4)', () => {
  it('gini: 0 for equal, near 1 for one-takes-all, null for nothing', () => {
    expect(gini([5, 5, 5, 5])).toBeCloseTo(0, 6);
    expect(gini([0, 0, 0, 100])).toBeCloseTo(0.75, 6);
    expect(gini([0, 0])).toBeNull();
  });

  it('top-10% share counts the best tenth of the whole pool', () => {
    expect(topShare([50, 10, 10, 10, 10, 10], 10)).toBeCloseTo(50 / 100, 6);
    expect(topShare([], 10)).toBeNull();
  });

  it('daily metrics per variant and for everyone, with the ratios', () => {
    const student = (/** @type {string} */ variant, /** @type {any} */ o = {}) => ({
      variant,
      impressions: 20,
      likes: 5,
      swipes: 10,
      matches: 0,
      blocks: 0,
      good: 0,
      reports: 0,
      inD7: false,
      returnedD7: false,
      inD30: false,
      returnedD30: false,
      ...o,
    });
    const rows = dailyMetrics(
      [
        student('control', { matches: 1, good: 1 }),
        student('control'),
        student('b', { matches: 2, good: 2, inD7: true, returnedD7: true }),
        student('b', { reports: 1, blocks: 1, swipes: 0, inD7: true }),
      ],
      [
        { variant: 'control', target: 't1', likes: 8 },
        { variant: 'b', target: 't1', likes: 2 },
      ],
      10,
    );
    const by = Object.fromEntries(rows.map((r) => [r.variant, r]));
    expect(Object.keys(by).sort()).toEqual(['all', 'b', 'control']);
    expect(by.all).toMatchObject({ activeStudents: 3, matches: 3, goodConversations: 3 });
    expect(by.b).toMatchObject({ activeStudents: 1, returnD7Cohort: 2, returnD7: 1, reports: 1 });
    expect(by.all?.topDecileLikeShare).toBeCloseTo(1, 6); // one target got every like
    const r = ratios(/** @type {any} */ (by.control));
    expect(r.goodConversationsPerActiveStudent).toBe(0.5);
    expect(r.matchesPer100Likes).toBe(10);
  });

  /** @param {number} gender @param {number} n @param {number} impressions */
  const group = (gender, n, impressions, isNew = false) =>
    Array.from({ length: n }, () => ({ gender, isNew, impressions, likes: 1 }));

  it('the fairness report is aggregate only and hides small groups', () => {
    const report = fairnessReport([
      ...group(0, 30, 10),
      ...group(1, 30, 20),
      ...group(2, 5, 50),
      ...group(0, 25, 5, true),
    ]);
    expect(report.profiles).toBe(90);
    expect(report.byGender.find((g) => g.group === 'non_binary')).toMatchObject({
      profiles: null,
      impressionShare: null,
    });
    expect(report.byGender.find((g) => g.group === 'men')?.profiles).toBe(30);
    expect(report.newProfiles.ratio).toBeLessThan(1);
    // Nothing but the allowed keys: never religion, caste, language, home state or diet.
    const text = JSON.stringify(report);
    for (const word of ['religion', 'caste', 'language', 'state', 'diet', 'college'])
      expect(text).not.toContain(word);
  });
});

describe('experiments, metrics and fairness against Postgres (Phase 17, Stage 4)', () => {
  /** @type {import('../../platform/helpers.js').Infra} */
  let infra;
  /** @type {import('postgres').Sql} */
  let camel;
  let now = new Date('2026-12-08T10:00:00Z');
  const flags = /** @type {Record<string, boolean>} */ ({});
  /** @type {any[]} */
  const audit = [];
  const logger = /** @type {any} */ ({ warn() {}, info() {}, error() {}, debug() {} });
  /** @type {Record<string, number>} */
  const gauges = {};
  /** @type {ReturnType<typeof makeExperiments>} */
  let api;
  const trail = { entry: (/** @type {any} */ facts) => ({ ...facts, actorId: 'staff' }) };

  beforeAll(async () => {
    infra = await startInfra();
    camel = postgres(infra.adminUrl, { max: 4, transform: postgres.camel, onnotice: () => {} });
    await infra.admin`SELECT discovery.ensure_partitions(2)`;
    api = makeExperiments(
      /** @type {any} */ ({
        uow: {
          run: (/** @type {any} */ fn) =>
            camel.begin((tx) =>
              fn({
                stores: createDiscoveryStores(tx),
                emit: async (/** @type {any} */ _event, /** @type {any} */ payload) => {
                  audit.push(payload);
                },
              }),
            ),
        },
        read: (/** @type {any} */ fn) => fn(createDiscoveryStores(/** @type {any} */ (camel))),
        flags: {
          isEnabledOr: async (
            /** @type {string} */ key,
            /** @type {any} */ _s,
            /** @type {boolean} */ d,
          ) => new Map(Object.entries(flags)).get(key) ?? d,
        },
        metrics: {
          setGauge: (
            /** @type {string} */ name,
            /** @type {any} */ _h,
            /** @type {any} */ _l,
            /** @type {number} */ v,
          ) => {
            // eslint-disable-next-line security/detect-object-injection -- test double
            gauges[name] = v;
          },
        },
        clock: { now: () => now },
        logger,
      }),
    );
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await camel?.end({ timeout: 5 });
    await infra?.stop();
  }, HOOK_TIMEOUT_MS);

  const variants = [control, more];
  /** @type {string} */
  let experimentId;

  it('with nothing running, everyone is in the control (null)', async () => {
    expect(await api.variantFor(randomUUID())).toBeNull();
  });

  it('starting an experiment is audited, refuses bad variants, and only one runs at a time', async () => {
    await expect(
      api.admin.startExperiment({ name: 'bad', hypothesis: '', variants: [control] }, STAFF, trail),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const started = await api.admin.startExperiment(
      { name: 'More weight on interests', hypothesis: 'interests lift matches', variants },
      STAFF,
      trail,
    );
    experimentId = started.id;
    expect(started).toMatchObject({ status: 'running', assigned: 0 });
    expect(audit.at(-1)).toMatchObject({ action: 'experiment.started', targetId: experimentId });
    await expect(
      api.admin.startExperiment({ name: 'Second', hypothesis: '', variants }, STAFF, trail),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('a student is assigned once, stably, and the assignment is recorded', async () => {
    const ids = Array.from({ length: 200 }, () => randomUUID());
    const first = await Promise.all(ids.map((id) => api.variantFor(id)));
    const second = await Promise.all(ids.map((id) => api.variantFor(id)));
    expect(first.map((v) => v?.variant)).toEqual(second.map((v) => v?.variant));
    const [row] = await infra.admin`SELECT count(*)::int AS n FROM discovery.experiment_assignments
      WHERE experiment_id = ${experimentId}`;
    expect(row?.n).toBe(200);
    const counts = Object.groupBy(first, (v) => v?.variant ?? '');
    expect(counts.control?.length).toBeGreaterThan(70);
    expect(counts.more_interests?.length).toBeGreaterThan(70);
    expect(first.find((v) => v?.variant === 'control')?.overrides).toEqual({});
    expect(first.find((v) => v?.variant === 'more_interests')?.overrides).toEqual({
      weightInterests: 0.6,
    });
  });

  it('the kill switch recs.experiments puts everyone back on the control at once', async () => {
    flags['recs.experiments'] = false;
    expect(await api.variantFor(randomUUID())).toBeNull();
    delete flags['recs.experiments'];
  });

  it('a student the database cannot reach is simply in the control', async () => {
    const broken = makeExperiments(
      /** @type {any} */ ({
        uow: { run: async () => Promise.reject(new Error('down')) },
        read: async () => Promise.reject(new Error('down')),
        flags: { isEnabledOr: async () => true },
        metrics: {},
        clock: { now: () => now },
        logger,
      }),
    );
    expect(await broken.variantFor(randomUUID())).toBeNull();
  });

  it('the daily job computes the metrics per variant from the interaction log', async () => {
    const [a, b] = await infra.admin`SELECT user_id FROM discovery.experiment_assignments
      WHERE experiment_id = ${experimentId} ORDER BY variant LIMIT 1`.then(async () => {
      const rows = await infra.admin`SELECT user_id, variant FROM discovery.experiment_assignments
        WHERE experiment_id = ${experimentId} ORDER BY variant, user_id`;
      return [
        rows.find((r) => r.variant === 'control'),
        rows.find((r) => r.variant === 'more_interests'),
      ];
    });
    const day = '2026-12-09';
    const at = `${day}T12:00:00Z`;
    const target = randomUUID();
    const rows = (
      /** @type {string} */ user,
      /** @type {number} */ kind,
      /** @type {string} */ t = target,
    ) =>
      infra.admin`INSERT INTO discovery.interactions (user_id, target_id, kind, created_at)
        VALUES (${user}, ${t}, ${kind}, ${at})`;
    for (const who of [a, b]) {
      const u = String(who?.user_id);
      await rows(u, 1);
      await rows(u, 4);
      await rows(u, 6);
    }
    const partner = randomUUID();
    await rows(String(a?.user_id), 9, partner);
    await rows(String(a?.user_id), 10, partner);
    await rows(String(b?.user_id), 10, partner); // ten messages without both replied: not good
    await rows(String(b?.user_id), 8, randomUUID());
    await infra.admin`INSERT INTO discovery.report_marks (day, reporter_id) VALUES (${day}, ${String(b?.user_id)})`;
    now = new Date('2026-12-10T00:20:00Z');
    await api.metricsDaily();
    const out = await infra.admin`SELECT * FROM discovery.recs_metrics_daily WHERE day = ${day}`;
    const by = Object.fromEntries(out.map((r) => [r.variant, r]));
    expect(by.control).toMatchObject({ active_students: 1, good_conversations: 1, matches: 1 });
    expect(by.more_interests).toMatchObject({ good_conversations: 0, blocks: 1, reports: 1 });
    expect(by.all).toMatchObject({ matches: 2, good_conversations: 1 });
    expect(gauges.vouch_recs_metrics_computed_timestamp_seconds).toBeGreaterThan(0);
    // Idempotent: running again replaces the rows.
    await api.metricsDaily();
    const again =
      await infra.admin`SELECT count(*)::int AS n FROM discovery.recs_metrics_daily WHERE day = ${day}`;
    expect(again[0]?.n).toBe(out.length);
    const shown = await api.admin.metrics({ days: 90 });
    expect(shown.items.length).toBeGreaterThan(0);
    expect(JSON.stringify(shown)).not.toMatch(/user_?id/i);
  });

  it('stopping returns everyone to the control, is audited, and cannot be repeated', async () => {
    const stopped = await api.admin.stopExperiment(experimentId, { note: 'done' }, STAFF, trail);
    expect(stopped.status).toBe('stopped');
    expect(audit.at(-1)).toMatchObject({ action: 'experiment.stopped' });
    expect(await api.variantFor(randomUUID())).toBeNull();
    await expect(
      api.admin.stopExperiment(experimentId, { note: 'again' }, STAFF, trail),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      api.admin.stopExperiment(randomUUID(), { note: 'x' }, STAFF, trail),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // A new one can start now.
    const next = await api.admin.startExperiment(
      { name: 'Round two', hypothesis: '', variants },
      STAFF,
      trail,
    );
    expect(next.status).toBe('running');
    await api.admin.stopExperiment(next.id, { note: 'cleanup' }, STAFF, trail);
  });

  it('a report mark keeps the reporter and the day, never the target', async () => {
    const cols = await infra.admin`SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'discovery' AND table_name = 'report_marks' ORDER BY 1`;
    expect(cols.map((c) => c.column_name)).toEqual(['day', 'n', 'reporter_id']);
  });

  it('the monthly fairness report is stored and read back, aggregate only', async () => {
    now = new Date('2026-12-02T02:00:00Z');
    const result = await api.fairnessMonthly();
    expect(result.month).toBe('2026-11-01');
    const shown = await api.admin.fairness();
    expect(shown.items[0]?.month).toBe('2026-11-01');
    expect(Object.keys(shown.items[0]?.report ?? {}).sort()).toEqual(
      ['byGender', 'exposure', 'likes', 'newProfiles', 'profiles'].sort(),
    );
  });

  it('erasing a student removes their assignments and report marks', async () => {
    const id = randomUUID();
    const [exp] = await infra.admin`INSERT INTO discovery.experiments (name, variants, status)
      VALUES ('erasure', ${infra.admin.json(/** @type {any} */ (variants))}, 'stopped') RETURNING id`;
    await infra.admin`INSERT INTO discovery.experiment_assignments (experiment_id, user_id, variant)
      VALUES (${String(exp?.id)}, ${id}, 'control')`;
    await infra.admin`INSERT INTO discovery.report_marks (day, reporter_id) VALUES ('2026-12-01', ${id})`;
    await camel.begin((tx) => createDiscoveryStores(tx).experiments.removeForUser(id));
    const left =
      await infra.admin`SELECT (SELECT count(*) FROM discovery.experiment_assignments WHERE user_id = ${id})::int
      + (SELECT count(*) FROM discovery.report_marks WHERE reporter_id = ${id})::int AS n`;
    expect(left[0]?.n).toBe(0);
  });

  it('the export names the student’s own groups and nothing else', async () => {
    const id = randomUUID();
    const [exp] =
      await infra.admin`SELECT id FROM discovery.experiments ORDER BY started_at LIMIT 1`;
    await infra.admin`INSERT INTO discovery.experiment_assignments (experiment_id, user_id, variant)
      VALUES (${String(exp?.id)}, ${id}, 'control')`;
    const out = await api.exportFor(id);
    expect(out.rankingTests).toHaveLength(1);
    expect(Object.keys(out.rankingTests[0] ?? {}).sort()).toEqual(['group', 'name', 'since']);
  });
});
