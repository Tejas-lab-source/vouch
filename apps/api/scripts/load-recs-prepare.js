// @ts-check
/**
 * Prepares the Phase 17 load test (`load/run-recs.sh`). Development and load environments only.
 * For every active student it writes a synthetic taste summary (as if they had swiped about 150
 * cards) and, for the cluster they belong to, a collaborative-filtering vector pair, and records
 * one usable model. The values are random: this measures what ranking COSTS at 20,000 students,
 * not how good it is (quality is the trainer's offline evaluation and the A/B test).
 * Usage: DATABASE_URL=… REDIS_URL=… node scripts/load-recs-prepare.js
 */
import postgres from 'postgres';
import { createPrng } from './lib/prng.js';
import { featuresOf } from '../src/modules/discovery/domain/taste.js';

const env = process.env;
if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
if (env.DEPLOY_ENV === 'production' || env.DEPLOY_ENV === 'staging') {
  throw new Error('never run the load preparation against a deployed environment');
}
const sql = postgres(env.DATABASE_URL, { max: 2, onnotice: () => {} });
const prng = createPrng(20261209);
const DIMS = 32;

try {
  const rows = await sql`SELECT user_id, cluster_id, looking_for, interests::int[] AS interests,
      drinking, smoking, workout, diet, course::int AS course
    FROM profiles.candidates_v`;
  const pool = [
    ...new Set(
      rows.slice(0, 500).flatMap((r) =>
        featuresOf({
          interests: r.interests,
          lookingFor: r.looking_for,
          drinking: r.drinking,
          smoking: r.smoking,
          workout: r.workout,
          diet: r.diet,
          course: r.course,
        }),
      ),
    ),
  ];
  /** @type {Map<string, number[]>} */
  const base = new Map();
  const noise = () => prng.int(-1000, 1000) / 4000;
  const summaries = [];
  const vectors = [];
  for (const r of rows) {
    if (!base.has(r.cluster_id))
      base.set(
        r.cluster_id,
        Array.from({ length: DIMS }, () => prng.int(-1000, 1000) / 1000),
      );
    const b = /** @type {number[]} */ (base.get(r.cluster_id));
    const weights = Object.fromEntries(
      Array.from({ length: 24 }, () => [prng.pick(pool), prng.int(-300, 300) / 1000]),
    );
    summaries.push({
      user_id: r.user_id,
      swipes: prng.int(60, 300),
      overall: prng.int(150, 600) / 1000,
      weights: sql.json(weights),
    });
    vectors.push({
      model_version: 1,
      user_id: r.user_id,
      vector: b.map((x) => x + noise()),
      appeal: b.map((x) => x + noise()),
    });
  }
  await sql`INSERT INTO discovery.cf_models (version, window_days, dims, users, swipes, metrics, usable, reason)
    VALUES (1, 30, 32, ${rows.length}, 400000, ${sql.json({ lift: 0.08 })}, true, 'load test (synthetic)')
    ON CONFLICT DO NOTHING`;
  for (let i = 0; i < summaries.length; i += 500) {
    await sql`INSERT INTO discovery.taste_summary ${sql(/** @type {any} */ (summaries.slice(i, i + 500)))} ON CONFLICT DO NOTHING`;
    await sql`INSERT INTO discovery.user_vectors ${sql(/** @type {any} */ (vectors.slice(i, i + 500)))} ON CONFLICT DO NOTHING`;
  }
  process.stdout.write(`prepared taste summaries and vectors for ${rows.length} students\n`);
} finally {
  await sql.end({ timeout: 5 });
}
