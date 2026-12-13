// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { COLLEGE_ID, startBackend } from '../phase10/harness.js';

/**
 * Phase 26, stage C: with `clubs.v1` on, only verified students of the club's college and campus
 * may follow it (a club with no campus is college-wide). With the flag off, Phase 25 follows are
 * unchanged. Unfollowing is always allowed.
 * @param {Record<string, string>} env
 */
async function setUp(env) {
  const b = await startBackend({ FEED_CACHE_SECONDS: '0', ...env });
  const sql = b.infra.admin;
  const [main] = await sql`SELECT id FROM platform.campuses
    WHERE college_id = ${COLLEGE_ID} AND slug = 'main'`;
  const north = randomUUID();
  await sql`INSERT INTO platform.campuses (id, college_id, name, slug)
    VALUES (${north}, ${COLLEGE_ID}, 'North campus', 'north')`;
  /** @param {string} name @param {string | null} college @param {string | null} campus */
  const club = async (name, college, campus) => {
    const id = String(b.app.platform.newId());
    await sql`INSERT INTO clubs.clubs (id, college_id, campus_id, name, name_normalised, category)
      VALUES (${id}, ${college}, ${campus}, ${name}, ${name.toLowerCase()}, 'tech')`;
    return id;
  };
  const clubs = {
    main: await club('Main Robotics', COLLEGE_ID, main.id),
    north: await club('North Robotics', COLLEGE_ID, north),
    wide: await club('College Quiz', COLLEGE_ID, null),
    elsewhere: await club('Elsewhere Club', randomUUID(), null),
  };
  const student = async () => {
    const user = await b.signUp();
    await b.activateProfile(user);
    await sql`UPDATE identity.users SET campus_id = ${main.id} WHERE id = ${user.id}`;
    return user;
  };
  /** @param {{ token: string }} user @param {string} clubId @param {'POST' | 'DELETE'} [method] */
  const follow = (user, clubId, method = 'POST') =>
    b.call(method, `/v1/clubs/${clubId}/follow`, { token: user.token });
  return { b, clubs, student, follow };
}

describe('club follows: same college and campus, verified (Phase 26C, clubs.v1 on)', () => {
  /** @type {Awaited<ReturnType<typeof setUp>>} */
  let t;
  beforeAll(async () => {
    t = await setUp({ CLUBS_ENABLED: 'true' });
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => t?.b.stop(), HOOK_TIMEOUT_MS);

  it('my campus and college-wide clubs: allowed, and the follower counter moves', async () => {
    const me = await t.student();
    const res = await t.follow(me, t.clubs.main);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ following: true, followerCount: 1 });
    expect((await t.follow(me, t.clubs.wide)).status).toBe(200);
    const [row] = await t.b.infra.admin`SELECT follower_count FROM clubs.clubs
      WHERE id = ${t.clubs.main}`;
    expect(row.follower_count).toBe(1);
    const off = await t.follow(me, t.clubs.main, 'DELETE');
    expect(off.body).toMatchObject({ following: false, followerCount: 0 });
  });

  it('another campus or another college: refused with the reason; never stored', async () => {
    const me = await t.student();
    const north = await t.follow(me, t.clubs.north);
    expect(north.status).toBe(403);
    expect(north.body.error.code).toBe('FORBIDDEN');
    const elsewhere = await t.follow(me, t.clubs.elsewhere);
    expect(elsewhere.status).toBe(403);
    const rows = await t.b.infra.admin`SELECT count(*)::int AS n FROM clubs.follows
      WHERE user_id = ${me.id}`;
    expect(rows[0].n).toBe(0);
  });

  it('no campus picked at a multi-campus college: only college-wide clubs', async () => {
    const me = await t.student();
    await t.b.infra.admin`UPDATE identity.users SET campus_id = NULL WHERE id = ${me.id}`;
    expect((await t.follow(me, t.clubs.main)).status).toBe(403);
    expect((await t.follow(me, t.clubs.wide)).status).toBe(200);
  });

  it('a suspended club cannot be followed (it is not visible)', async () => {
    const me = await t.student();
    await t.b.infra.admin`UPDATE clubs.clubs SET status = 'suspended' WHERE id = ${t.clubs.wide}`;
    expect((await t.follow(me, t.clubs.wide)).status).toBe(404);
    await t.b.infra.admin`UPDATE clubs.clubs SET status = 'active' WHERE id = ${t.clubs.wide}`;
  });
});

describe('club follows with clubs.v1 off (Phase 25 behaviour kept)', () => {
  /** @type {Awaited<ReturnType<typeof setUp>>} */
  let t;
  beforeAll(async () => {
    t = await setUp({ CLUBS_ENABLED: 'false' });
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => t?.b.stop(), HOOK_TIMEOUT_MS);

  it('any visible club can be followed, as before', async () => {
    const me = await t.student();
    expect((await t.follow(me, t.clubs.north)).status).toBe(200);
    expect((await t.follow(me, t.clubs.elsewhere)).status).toBe(200);
  });
});
