// @ts-check
import { buildSeedData } from '../../scripts/seed.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listMigrationNames, migrate } from '../../migrations/run.js';
import { asRole, DB_HOOK_TIMEOUT_MS, startDatabase } from './helpers.js';

const FIRST_V2 = '20261206100000_profiles_v2';

/** Phase 16 Stage 1 migrations: the upgrade of old active profiles, and the published view. */
describe('profile v2 migrations (Phase 16)', () => {
  /** @type {import('./helpers.js').TestDatabase} */
  let db;
  const data = buildSeedData();
  const [u0, u1, u2] = data.users.map((u) => /** @type {any} */ (u));
  const clusterId = /** @type {any} */ (data.cluster).id;

  beforeAll(async () => {
    db = await startDatabase({ migrated: false });
    const before = listMigrationNames().indexOf(FIRST_V2);
    expect(before).toBeGreaterThan(0);
    // The database as Phase 15 left it, with active profiles that lack the new fields.
    await migrate({ databaseUrl: db.url, direction: 'up', count: before });
    await db.sql`INSERT INTO platform.campus_clusters ${db.sql(/** @type {any} */ (data.cluster))}`;
    await db.sql`INSERT INTO platform.colleges ${db.sql(/** @type {any} */ (data.colleges))}`;
    await db.sql`INSERT INTO identity.users ${db.sql(/** @type {any} */ ([u0, u1, u2]))}`;
    for (const u of [u0, u1, u2]) {
      await db.sql`INSERT INTO profiles.profiles (user_id, college_id, cluster_id, name, gender, interested_in, bio, birth_date, status, created_at, updated_at)
        VALUES (${u.id}, ${u.college_id}, ${clusterId}, 'Old', 0, ARRAY[1]::smallint[], ${'x'.repeat(40)}, ${u.birth_date}, 'active', now(), now())`;
    }
  }, DB_HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await db?.stop();
  }, DB_HOOK_TIMEOUT_MS);

  it('upgrades: an active profile without the new fields becomes pending with a marker', async () => {
    await migrate({ databaseUrl: db.url, direction: 'up' });
    const rows =
      await db.sql`SELECT status, hidden_reasons, onboarding_completed_at FROM profiles.profiles`;
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row).toMatchObject({
        status: 'pending',
        hidden_reasons: ['profile_upgrade'],
        onboarding_completed_at: null,
      });
    }
  });

  it('the tightened check refuses an active profile missing the new fields', async () => {
    await expect(
      db.sql`UPDATE profiles.profiles SET status = 'active' WHERE user_id = ${u0.id}`,
    ).rejects.toThrow(/profiles_active_complete/);
  });

  it('candidates_v hides a relationship style whose owner chose "hidden", and its dealbreaker', async () => {
    for (const [u, visibility] of [
      [u1, 'matching_only'],
      [u2, 'hidden'],
    ]) {
      await db.sql`UPDATE profiles.profiles SET status = 'active', hidden_reasons = '{}', looking_for = 'long_term',
          interests = ARRAY[101,102,103]::smallint[], relationship_style = 'monogamy',
          relationship_style_visibility = ${visibility},
          dealbreakers = ARRAY['relationship_style','smoking'] WHERE user_id = ${u.id}`;
    }
    const rows = await asRole(
      db.sql,
      'vouch_views',
      (tx) => tx`SELECT user_id, relationship_style, dealbreakers FROM profiles.candidates_v`,
    );
    const byId = new Map(rows.map((r) => [r.user_id, r]));
    expect(byId.size).toBe(2);
    expect(byId.get(u1.id)).toMatchObject({
      relationship_style: 'monogamy',
      dealbreakers: ['relationship_style', 'smoking'],
    });
    expect(byId.get(u2.id)).toMatchObject({ relationship_style: null, dealbreakers: ['smoking'] });
  });

  it('down then up again works; the new columns are gone, so the upgrade demotes everyone again', async () => {
    // Far enough back to undo the Phase 16 columns (headroom for later phases' migrations;
    // Phase 30's face-template migration took the last step of the old 70).
    await migrate({ databaseUrl: db.url, direction: 'down', count: 90 });
    await migrate({ databaseUrl: db.url, direction: 'up' });
    const rows = await asRole(
      db.sql,
      'vouch_views',
      (tx) => tx`SELECT count(*)::int AS n FROM profiles.candidates_v`,
    );
    expect(rows[0]?.n).toBe(0);
  });
});
