// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  LATE_MIGRATIONS,
  MIGRATIONS_TABLE,
  listMigrationNames,
  migrate,
  orderProblems,
} from '../../migrations/run.js';
import { DB_HOOK_TIMEOUT_MS, startDatabase } from './helpers.js';

/**
 * The migration order check. Production had run migrations dated up to 31 December when
 * Phase 29 added two radar migrations dated 25 December; the strict order check refused every
 * deploy ("Not run migration 20261225100000_radar_presence is preceding already run migration
 * 20261225100100_platform_campus_clusters_v"). Only the listed late migrations may run late.
 */
describe('migration order check', () => {
  const files = ['a_1', 'b_2', 'c_3', 'd_4'];

  it('passes a new database, a complete one and one that is simply behind', () => {
    expect(orderProblems([], files, [])).toEqual([]);
    expect(orderProblems(files, files, [])).toEqual([]);
    expect(orderProblems(['a_1', 'b_2'], files, [])).toEqual([]);
  });

  it('refuses a gap before a migration that has run, unless that migration is allowed late', () => {
    expect(orderProblems(['a_1', 'c_3'], files, [])).toEqual([
      'Not run migration b_2 is preceding already run migrations',
    ]);
    expect(orderProblems(['a_1', 'c_3'], files, ['b_2'])).toEqual([]);
    // Once run late, the order it ran in does not matter.
    expect(orderProblems(['a_1', 'c_3', 'b_2'], files, ['b_2'])).toEqual([]);
  });

  it('refuses a migration that has run but whose file is gone', () => {
    expect(orderProblems(['a_1', 'x_9'], files, [])).toEqual([
      'Migration x_9 has run but its file is missing',
    ]);
  });

  it('lists only real migrations as late, both older than migrations added before them', () => {
    const names = listMigrationNames();
    for (const late of LATE_MIGRATIONS) expect(names).toContain(late);
    expect(names).toContain('20261231200100_chat_conversations_open_created_index');
  });

  describe('a database like production (everything up to Phase 30 ran, the radar two did not)', () => {
    /** @type {import('./helpers.js').TestDatabase} */
    let db;

    beforeAll(async () => {
      db = await startDatabase();
      // Undo exactly what the two late migrations do, and forget that they ran.
      await db.sql`DROP TABLE radar.campus_areas`;
      await db.sql`ALTER TABLE radar.settings DROP COLUMN enabled_at`;
      await db.sql`DELETE FROM ${db.sql(MIGRATIONS_TABLE)} WHERE name IN ${db.sql([...LATE_MIGRATIONS])}`;
    }, DB_HOOK_TIMEOUT_MS);
    afterAll(async () => {
      await db?.stop();
    }, DB_HOOK_TIMEOUT_MS);

    it('a deploy runs the two late migrations, then later deploys run nothing', async () => {
      const ran = await migrate({ databaseUrl: db.url, direction: 'up' });
      expect(ran).toEqual([...LATE_MIGRATIONS]);
      const [table] = await db.sql`SELECT to_regclass('radar.campus_areas') AS name`;
      expect(table?.name).toBe('radar.campus_areas');
      const column = await db.sql`SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'radar' AND table_name = 'settings' AND column_name = 'enabled_at'`;
      expect(column).toHaveLength(1);
      expect(await migrate({ databaseUrl: db.url, direction: 'up' })).toEqual([]);
    });

    it('still refuses any other migration that would run out of order', async () => {
      const name = '20261231200000_clubs_posts_published_feed_index';
      const [row] = await db.sql`DELETE FROM ${db.sql(MIGRATIONS_TABLE)} WHERE name = ${name}
        RETURNING name, run_on`;
      try {
        await expect(migrate({ databaseUrl: db.url, direction: 'up' })).rejects.toThrow(
          `Not run migration ${name} is preceding already run migrations`,
        );
      } finally {
        await db.sql`INSERT INTO ${db.sql(MIGRATIONS_TABLE)} (name, run_on)
          VALUES (${row.name}, ${row.run_on})`;
      }
      expect(await migrate({ databaseUrl: db.url, direction: 'up' })).toEqual([]);
    });
  });
});
