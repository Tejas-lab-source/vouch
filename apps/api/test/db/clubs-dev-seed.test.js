// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addClubsSeed,
  buildSeedRows,
  JIIT_DOMAIN,
  removeClubsSeed,
  SEED_CLUBS,
  seedIds,
} from '../../scripts/clubs-dev-seed.js';
import { DB_HOOK_TIMEOUT_MS, startDatabase } from './helpers.js';

describe('Phase 26 clubs dev seed', () => {
  /** @type {import('./helpers.js').TestDatabase} */
  let db;

  beforeAll(async () => {
    db = await startDatabase();
  }, DB_HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await db?.stop();
  }, DB_HOOK_TIMEOUT_MS);

  it('builds the same ids and rows on every call', () => {
    expect(seedIds()).toEqual(seedIds());
    const where = { collegeId: 'c', campusId: 'k', clusterId: 'x' };
    const now = new Date('2026-12-29T10:00:00Z');
    expect(buildSeedRows(where, now)).toEqual(buildSeedRows(where, now));
    expect(SEED_CLUBS).toHaveLength(8);
    expect(SEED_CLUBS.filter((c) => c.unclaimed)).toHaveLength(1);
  });

  it(
    'adds JIIT Sector 62 with 8 clubs, idempotently, and removes every row again',
    async () => {
      const first = await addClubsSeed(db.sql);
      const second = await addClubsSeed(db.sql);
      expect(second.collegeId).toBe(first.collegeId);

      const [college] = await db.sql`SELECT name, email_domains FROM platform.colleges
        WHERE id = ${first.collegeId}`;
      expect(college).toMatchObject({ name: 'JIIT Noida', email_domains: [JIIT_DOMAIN] });
      const [campus] =
        await db.sql`SELECT name FROM platform.campuses WHERE id = ${first.campusId}`;
      expect(campus?.name).toBe('Sector 62');

      const clubs = await db.sql`SELECT name, status, campus_id, follower_count, post_count
        FROM clubs.clubs WHERE college_id = ${first.collegeId} ORDER BY name`;
      expect(clubs).toHaveLength(8);
      expect(clubs.filter((c) => c.status === 'active')).toHaveLength(7);
      expect(clubs.filter((c) => c.status === 'unclaimed')).toHaveLength(1);
      expect(clubs.every((c) => c.campus_id === first.campusId)).toBe(true);
      // The count triggers ran: the seed's followers and posts show on the clubs.
      const coding = clubs.find((c) => c.name.startsWith('Coding Ninjas'));
      expect(coding).toMatchObject({ follower_count: 6, post_count: 3 });
      const quiz = clubs.find((c) => c.status === 'unclaimed');
      expect(quiz).toMatchObject({ follower_count: 0, post_count: 0 });

      const [team] = await db.sql`SELECT
          count(*) FILTER (WHERE role = 'admin')::int AS admins,
          count(*) FILTER (WHERE role = 'editor')::int AS editors
        FROM clubs.grants g JOIN clubs.clubs c ON c.id = g.club_id
        WHERE c.college_id = ${first.collegeId} AND g.ended_at IS NULL`;
      expect(team).toEqual({ admins: 7, editors: 2 });
      const [bells] = await db.sql`SELECT count(*)::int AS n FROM clubs.follows f
        JOIN clubs.clubs c ON c.id = f.club_id WHERE c.college_id = ${first.collegeId} AND f.notify`;
      expect(bells?.n).toBe(4);
      const [students] = await db.sql`SELECT count(*)::int AS n FROM identity.users
        WHERE campus_id = ${first.campusId}`;
      expect(students?.n).toBe(12);

      const removed = await removeClubsSeed(db.sql);
      expect(removed.deleted).toBeGreaterThan(0);
      const [left] = await db.sql`SELECT
          (SELECT count(*)::int FROM clubs.clubs WHERE college_id = ${first.collegeId}) AS clubs,
          (SELECT count(*)::int FROM identity.users WHERE id = ANY(${seedIds().all}::uuid[])) AS users,
          (SELECT count(*)::int FROM platform.colleges WHERE id = ${first.collegeId}) AS colleges`;
      expect(left).toEqual({ clubs: 0, users: 0, colleges: 0 });
    },
    DB_HOOK_TIMEOUT_MS,
  );
});
