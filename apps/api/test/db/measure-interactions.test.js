// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DB_HOOK_TIMEOUT_MS, startDatabase } from './helpers.js';

/**
 * Phase 16, Stage 4: the real size of an interaction row, for `docs/data-model.md`. Skipped
 * unless MEASURE_INTERACTIONS=1 (it writes 400,000 rows and takes a little while).
 */
describe.skipIf(process.env.MEASURE_INTERACTIONS !== '1')('interaction row size', () => {
  /** @type {Awaited<ReturnType<typeof startDatabase>>} */
  let db;
  beforeAll(async () => {
    db = await startDatabase();
  }, DB_HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await db?.stop();
  }, DB_HOOK_TIMEOUT_MS);

  it('prints bytes per row (heap and the two indexes) for a realistic mix of kinds', async () => {
    const part = 'interactions_measure';
    await db.sql.unsafe(`CREATE TABLE discovery.${part} PARTITION OF discovery.interactions
      FOR VALUES FROM ('2020-01-01') TO ('2020-02-01')`);
    // 2,000 people, mixed kinds as a real day looks: 60% impressions (with position and build
    // id), 15% opens, 5% photos, 10% likes, 8% passes, 2% the rest.
    await db.sql.unsafe(`
      INSERT INTO discovery.interactions (user_id, target_id, kind, dwell, position, deck_build_id, created_at)
      SELECT u, t,
        k, CASE WHEN k = 2 THEN 1 + (i % 3) END,
        CASE WHEN k = 1 THEN i % 10 END,
        CASE WHEN k = 1 THEN gen_random_uuid() END,
        '2020-01-01'::timestamptz + (i * interval '6 seconds')
      FROM (
        SELECT i, gen_random_uuid() AS u, gen_random_uuid() AS t,
          CASE WHEN r < 60 THEN 1 WHEN r < 75 THEN 2 WHEN r < 80 THEN 3 WHEN r < 90 THEN 4
               WHEN r < 98 THEN 5 ELSE 6 END AS k
        FROM (SELECT i, (i::bigint * 7919) % 100 AS r FROM generate_series(1, 400000) AS i) s
      ) x`);
    await db.sql.unsafe(`VACUUM (ANALYZE) discovery.${part}`);
    const [m] = await db.sql`SELECT
      pg_relation_size(${`discovery.${part}`}::regclass) AS heap,
      pg_indexes_size(${`discovery.${part}`}::regclass) AS idx,
      (SELECT count(*) FROM discovery.interactions) AS n`;
    const n = Number(m.n);
    const heap = Number(m.heap) / n;
    const idx = Number(m.idx) / n;
    process.stdout.write(
      `INTERACTION_ROW_SIZE ${JSON.stringify({ rows: n, heapBytesPerRow: Math.round(heap), indexBytesPerRow: Math.round(idx), totalBytesPerRow: Math.round(heap + idx) })}\n`,
    );
    expect(n).toBe(400000);
  }, 180_000);
});
