// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listMigrationNames, migrate } from '../../migrations/run.js';
import { seed } from '../../scripts/seed.js';
import { DB_HOOK_TIMEOUT_MS, startDatabase } from './helpers.js';

const FIRST_P24 = '20261225100000_profiles_discovery_settings';

/** Phase 24 (ADR 0115, owner decision D5): the split of "only my college", and its backfill. */
describe('Phase 24 backfill', () => {
  /** @type {import('./helpers.js').TestDatabase} */
  let db;
  /** @type {{ only: string[], all: string[], pending: string[] }} */
  const ids = { only: [], all: [], pending: [] };

  beforeAll(async () => {
    db = await startDatabase({ migrated: false });
    const before = listMigrationNames().indexOf(FIRST_P24);
    expect(before).toBeGreaterThan(0);
    await migrate({ databaseUrl: db.url, direction: 'up', count: before });
    await seed(db.sql);
    const rows = await db.sql`SELECT user_id FROM profiles.profiles
      WHERE status = 'active' ORDER BY user_id LIMIT 30`;
    ids.only = rows.slice(0, 10).map((r) => r.user_id);
    ids.all = rows.slice(10, 20).map((r) => r.user_id);
    ids.pending = rows.slice(20, 30).map((r) => r.user_id);
    await db.sql`UPDATE profiles.profiles SET only_my_college = true WHERE user_id IN ${db.sql(ids.only)}`;
    await db.sql`UPDATE profiles.profiles SET status = 'pending', onboarding_completed_at = NULL
      WHERE user_id IN ${db.sql(ids.pending)}`;
    await migrate({ databaseUrl: db.url, direction: 'up' });
  }, DB_HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await db?.stop();
  }, DB_HOOK_TIMEOUT_MS);

  it('only_my_college = true becomes my_college for BOTH the filter and the visibility', async () => {
    const rows = await db.sql`SELECT college_filter, college_visibility FROM profiles.profiles
      WHERE user_id IN ${db.sql(ids.only)}`;
    expect(rows).toHaveLength(10);
    for (const row of rows) {
      expect(row).toEqual({ college_filter: 'my_college', college_visibility: 'my_college' });
    }
  });

  it('everyone else gets all_colleges for both; nobody is left without a value', async () => {
    const [counts] = await db.sql`SELECT
        count(*) FILTER (WHERE only_my_college AND (college_filter <> 'my_college' OR college_visibility <> 'my_college'))::int AS bad_on,
        count(*) FILTER (WHERE NOT only_my_college AND (college_filter <> 'all_colleges' OR college_visibility <> 'all_colleges'))::int AS bad_off,
        count(*) FILTER (WHERE college_filter IS NULL OR college_visibility IS NULL)::int AS missing,
        count(*)::int AS total
      FROM profiles.profiles`;
    expect(counts).toMatchObject({ bad_on: 0, bad_off: 0, missing: 0 });
    expect(counts.total).toBeGreaterThan(1000);
  });

  it('nobody starts visiting: discovery cluster empty, version 0', async () => {
    const [row] = await db.sql`SELECT
        count(*) FILTER (WHERE discovery_cluster_id IS NOT NULL)::int AS visiting,
        count(*) FILTER (WHERE discovery_settings_version <> 0)::int AS bumped
      FROM profiles.profiles`;
    expect(row).toEqual({ visiting: 0, bumped: 0 });
  });

  it('active profiles count as already activated and seen (no success screen for them)', async () => {
    const [row] = await db.sql`SELECT
        count(*) FILTER (WHERE status = 'active' AND (activated_at IS NULL OR activation_seen_at IS NULL))::int AS active_missing,
        count(*) FILTER (WHERE user_id IN ${db.sql(ids.pending)} AND activated_at IS NOT NULL)::int AS pending_activated
      FROM profiles.profiles`;
    expect(row).toEqual({ active_missing: 0, pending_activated: 0 });
  });

  it('the published view exposes the new columns and the effective cluster', async () => {
    const [row] = await db.sql`SELECT college_filter, college_visibility, discovery_cluster_id,
        effective_cluster_id = cluster_id AS at_home, discovery_settings_version
      FROM profiles.candidates_v WHERE user_id = ${ids.only[0] ?? ''}`;
    expect(row).toMatchObject({
      college_filter: 'my_college',
      college_visibility: 'my_college',
      discovery_cluster_id: null,
      at_home: true,
      discovery_settings_version: 0,
    });
  });

  it('the check constraint refuses an unknown value', async () => {
    await expect(
      db.sql`UPDATE profiles.profiles SET college_filter = 'everyone' WHERE user_id = ${ids.all[0] ?? ''}`,
    ).rejects.toThrow(/check/i);
  });
});
