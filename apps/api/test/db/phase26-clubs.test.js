// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listMigrationNames, migrate } from '../../migrations/run.js';
import { DB_HOOK_TIMEOUT_MS, startDatabase } from './helpers.js';

const STAGE_C = '20261229100400_clubs_pages';
const id = () => randomUUID();

/**
 * Phase 26, stage C: club pages on the Phase 15B tables. Phase 15B rows (old categories, a hidden
 * club, heads' grants, follows, posts) come through the upgrade with every value kept, and the
 * downgrade restores them exactly. Owner rule: no new club tables and nothing lost.
 */
describe('Phase 26C clubs migration', () => {
  /** @type {import('./helpers.js').TestDatabase} */
  let db;
  const ids = {
    cluster: id(),
    oneCampus: id(),
    twoCampus: id(),
    dance: id(),
    drama: id(),
    hidden: id(),
    jiit: id(),
    clash: id(),
    request: id(),
    grant: id(),
    post: id(),
    hiddenPost: id(),
  };
  /** @type {any[]} */
  let before = [];

  /** The Phase 15B shape of the test clubs and their posts. */
  const snapshot = async () => ({
    clubs: await db.sql`SELECT id, name, category, status, hidden_reason FROM clubs.clubs
      WHERE id IN ${db.sql([ids.dance, ids.drama, ids.hidden, ids.jiit, ids.clash])} ORDER BY id`,
    posts: await db.sql`SELECT id, category, status FROM clubs.posts ORDER BY id`,
    grants: await db.sql`SELECT id, user_id, club_id FROM clubs.grants ORDER BY id`,
    follows: await db.sql`SELECT club_id, user_id FROM clubs.follows ORDER BY club_id, user_id`,
  });

  beforeAll(async () => {
    db = await startDatabase({ migrated: false });
    const at = listMigrationNames().indexOf(STAGE_C);
    expect(at).toBeGreaterThan(0);
    await migrate({ databaseUrl: db.url, direction: 'up', count: at });
    const sql = db.sql;
    await sql`INSERT INTO platform.campus_clusters (id, name, city) VALUES (${ids.cluster}, 'P26 NCR', 'Noida')`;
    await sql`INSERT INTO platform.colleges (id, name, email_domains, cluster_id, city) VALUES
      (${ids.oneCampus}, 'One Campus College', ${['one.example.edu']}, ${ids.cluster}, 'Noida'),
      (${ids.twoCampus}, 'JIIT', ${['mail.jiit.ac.in']}, ${ids.cluster}, 'Noida')`;
    /** @param {string} cid @param {string | null} college @param {string} name @param {string} category @param {string} [status] */
    const club = (cid, college, name, category, status = 'active') =>
      sql`INSERT INTO clubs.clubs (id, college_id, name, name_normalised, category, status, hidden_reason)
        VALUES (${cid}, ${college}, ${name}, ${name.toLowerCase()}, ${category}, ${status},
          ${status === 'hidden' ? 'Spam reports' : null})`;
    await club(ids.dance, ids.oneCampus, 'Nritya Dance Crew', 'dance');
    await club(ids.drama, ids.oneCampus, 'Footlights!', 'drama');
    await club(ids.hidden, ids.oneCampus, 'Quiet Club', 'debate', 'hidden');
    await club(ids.jiit, ids.twoCampus, 'Robotics', 'tech');
    // Different names that make the same slug as "Robotics" in the same college.
    await club(ids.clash, ids.twoCampus, 'ROBOTICS!!', 'music');
    const head = id();
    await sql`INSERT INTO clubs.access_requests (id, user_id, college_id, club_id, role_in_club,
        club_link, guidelines_version, status, decided_at)
      VALUES (${ids.request}, ${head}, ${ids.oneCampus}, ${ids.dance}, 'President',
        'https://instagram.com/nritya', 'v1', 'approved', now())`;
    await sql`INSERT INTO clubs.grants (id, user_id, club_id, request_id, starts_at, expires_at)
      VALUES (${ids.grant}, ${head}, ${ids.dance}, ${ids.request}, now(), now() + interval '1 year')`;
    for (let i = 0; i < 3; i += 1) {
      await sql`INSERT INTO clubs.follows (club_id, user_id) VALUES (${ids.dance}, ${id()})`;
    }
    /** @param {string} pid @param {string} status @param {boolean} hide */
    const post = (pid, status, hide) =>
      sql`INSERT INTO clubs.posts (id, club_id, college_id, category, author_user_id, kind, body,
          status, published_at, hidden_at)
        VALUES (${pid}, ${ids.dance}, ${ids.oneCampus}, 'dance', ${head}, 'update', 'Auditions!',
          ${status}, now(), ${hide ? new Date() : null})`;
    await post(ids.post, 'published', false);
    await post(ids.hiddenPost, 'published', true);
    before = /** @type {any} */ (await snapshot());
    await migrate({ databaseUrl: db.url, direction: 'up' });
  }, DB_HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await db?.stop();
  }, DB_HOOK_TIMEOUT_MS);

  it('maps categories (decision O8) and keeps the old value', async () => {
    const rows = await db.sql`SELECT id, category, legacy_category FROM clubs.clubs
      WHERE id IN ${db.sql([ids.dance, ids.drama, ids.hidden, ids.jiit, ids.clash])}`;
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(ids.dance)).toMatchObject({
      category: 'dance_music',
      legacy_category: 'dance',
    });
    expect(byId.get(ids.drama)).toMatchObject({ category: 'cultural', legacy_category: 'drama' });
    expect(byId.get(ids.hidden)).toMatchObject({ category: 'literary', legacy_category: 'debate' });
    expect(byId.get(ids.jiit)).toMatchObject({ category: 'tech', legacy_category: null });
    const posts = await db.sql`SELECT DISTINCT category FROM clubs.posts`;
    expect(posts.map((p) => p.category)).toEqual(['dance_music']);
  });

  it('hidden becomes suspended (reason kept); the rest stay active', async () => {
    const rows = await db.sql`SELECT id, status, hidden_reason FROM clubs.clubs
      WHERE id IN ${db.sql([ids.dance, ids.hidden])}`;
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(ids.hidden)).toMatchObject({
      status: 'suspended',
      hidden_reason: 'Spam reports',
    });
    expect(byId.get(ids.dance)?.status).toBe('active');
  });

  it('campus: one-campus colleges get theirs; JIIT clubs stay college-wide', async () => {
    const [main] =
      await db.sql`SELECT id FROM platform.campuses WHERE college_id = ${ids.oneCampus}`;
    const rows = await db.sql`SELECT id, campus_id FROM clubs.clubs
      WHERE id IN ${db.sql([ids.dance, ids.jiit])}`;
    const byId = new Map(rows.map((r) => [r.id, r.campus_id]));
    expect(byId.get(ids.dance)).toBe(main.id);
    expect(byId.get(ids.jiit)).toBeNull();
  });

  it('slugs from names, unique per campus (a clash gets the end of the id)', async () => {
    const rows = await db.sql`SELECT id, slug FROM clubs.clubs
      WHERE id IN ${db.sql([ids.dance, ids.drama, ids.jiit, ids.clash])}`;
    const byId = new Map(rows.map((r) => [r.id, r.slug]));
    expect(byId.get(ids.dance)).toBe('nritya-dance-crew');
    expect(byId.get(ids.drama)).toBe('footlights');
    const robotics = [byId.get(ids.jiit), byId.get(ids.clash)].sort();
    expect(robotics[0]).toBe('robotics');
    expect(robotics[1]).toMatch(/^robotics-[0-9a-f]{6}$/);
    const [vouch] = await db.sql`SELECT slug FROM clubs.clubs WHERE official`;
    expect(vouch.slug).toBe('vouch');
  });

  it('a new club gets a slug even when its insert does not name one', async () => {
    const cid = id();
    await db.sql`INSERT INTO clubs.clubs (id, college_id, name, name_normalised, category)
      VALUES (${cid}, ${ids.oneCampus}, 'Nritya Dance Crew 2', 'nritya dance crew 2', 'dance_music')`;
    const [row] = await db.sql`SELECT slug, status FROM clubs.clubs WHERE id = ${cid}`;
    expect(row).toEqual({ slug: 'nritya-dance-crew-2', status: 'active' });
    await db.sql`DELETE FROM clubs.clubs WHERE id = ${cid}`;
  });

  it('every 15B head is an admin titled with the role from their request', async () => {
    const [grant] = await db.sql`SELECT role, title FROM clubs.grants WHERE id = ${ids.grant}`;
    expect(grant).toEqual({ role: 'admin', title: 'President' });
  });

  it('counters start right and follow every change in the same transaction', async () => {
    const counts = async () =>
      (await db.sql`SELECT follower_count, post_count FROM clubs.clubs WHERE id = ${ids.dance}`)[0];
    // Three follows; one visible post (the hidden one does not count).
    expect(await counts()).toEqual({ follower_count: 3, post_count: 1 });
    const fan = id();
    await db.sql`INSERT INTO clubs.follows (club_id, user_id) VALUES (${ids.dance}, ${fan})`;
    await db.sql`UPDATE clubs.posts SET hidden_at = NULL WHERE id = ${ids.hiddenPost}`;
    expect(await counts()).toEqual({ follower_count: 4, post_count: 2 });
    await db.sql`DELETE FROM clubs.follows WHERE user_id = ${fan}`;
    await db.sql`UPDATE clubs.posts SET hidden_at = now() WHERE id = ${ids.hiddenPost}`;
    expect(await counts()).toEqual({ follower_count: 3, post_count: 1 });
  });

  it('one club-page pin per club, next to staff feed pins', async () => {
    const staff = id();
    await db.sql`INSERT INTO clubs.pins (post_id, scope_college_id, pinned_by)
      VALUES (${ids.post}, ${ids.oneCampus}, ${staff})`;
    await db.sql`INSERT INTO clubs.pins (post_id, kind, scope_club_id, pinned_by)
      VALUES (${ids.post}, 'club', ${ids.dance}, ${staff})`;
    await expect(
      db.sql`INSERT INTO clubs.pins (post_id, kind, scope_club_id, pinned_by)
        VALUES (${ids.hiddenPost}, 'club', ${ids.dance}, ${staff})`,
    ).rejects.toThrow(/pins_one_per_club/);
    await db.sql`DELETE FROM clubs.pins WHERE post_id = ${ids.post} AND kind = 'feed'`;
  });

  it('down restores the Phase 15B rows exactly, and up again works', async () => {
    const count = listMigrationNames().length - listMigrationNames().indexOf(STAGE_C);
    await migrate({ databaseUrl: db.url, direction: 'down', count });
    expect(await snapshot()).toEqual(before);
    const [pins] = await db.sql`SELECT count(*)::int AS n FROM clubs.pins`;
    expect(pins.n).toBe(0);
    await migrate({ databaseUrl: db.url, direction: 'up' });
    const [again] = await db.sql`SELECT category, status FROM clubs.clubs WHERE id = ${ids.hidden}`;
    expect(again).toEqual({ category: 'literary', status: 'suspended' });
  });
});
