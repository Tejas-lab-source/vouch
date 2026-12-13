// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend, WAIT_MS } from '../phase10/harness.js';

const GUIDELINES = '2026-12-draft';

/**
 * Phase 26C follow-up: the category remap (O8) and hidden → suspended stay invisible while
 * `clubs.v1` is off. Web, mobile and admin then read the Phase 15B category (from
 * `legacy_category`) and status `hidden`, and Phase 15B category filters work as before. With
 * the flag on, the same rows read the new values. Also: the counter reconcile in `clubs.tick`.
 * @param {Record<string, string>} env
 */
async function setUp(env) {
  const b = await startBackend({ FEED_CACHE_SECONDS: '0', CLUB_POSTS_PER_DAY: '20', ...env });
  const mod = await (await b.createStaff('moderator')).login();
  const admin = await (await b.createStaff('admin')).login();
  /** @param {any} user @param {string} name @param {string} category */
  const clubFor = async (user, name, category) => {
    const asked = await b.call('POST', '/v1/club-access/requests', {
      token: user.token,
      body: {
        proposed: { name, category },
        roleInClub: 'Secretary',
        clubLink: 'https://www.instagram.com/club',
        coordinatorName: 'Prof. Rao',
        coordinatorEmail: 'rao@college.example.edu',
        guidelinesVersion: GUIDELINES,
        turnstileToken: 'dev',
      },
    });
    expect(asked.status, JSON.stringify(asked.body)).toBe(201);
    const decided = await b.call(
      'POST',
      `/v1/admin/club-requests/${asked.body.requestId}/decision`,
      { token: mod, body: { decision: 'approve', reason: 'Checked.' } },
    );
    expect(decided.status, JSON.stringify(decided.body)).toBe(200);
    const mine = await b.call('GET', '/v1/me/club-access', { token: user.token });
    return /** @type {string} */ (mine.body.grants[0].club.clubId);
  };
  /** @param {any} user @param {string} club @param {string} body */
  const publish = async (user, club, body) => {
    const created = await b.call('POST', `/v1/clubs/${club}/posts`, {
      token: user.token,
      body: { kind: 'update', body },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    if (created.body.status !== 'published') {
      await b.call('POST', `/v1/admin/posts/${created.body.postId}/decision`, {
        token: mod,
        body: { decision: 'approve', reason: 'Fine.' },
      });
    }
    return /** @type {string} */ (created.body.postId);
  };
  // Stored straight in the new values, as the 26C migration leaves an old 'drama' club.
  const poster = await b.signUp();
  await b.activateProfile(poster);
  const clubId = await clubFor(poster, 'Footlights', 'cultural');
  await b.infra.admin`UPDATE clubs.clubs SET legacy_category = 'drama' WHERE id = ${clubId}`;
  const postId = await publish(poster, clubId, 'Auditions open');
  const other = await b.signUp();
  await b.activateProfile(other);
  const otherClubId = await clubFor(other, 'Robotics', 'tech');
  const otherPostId = await publish(other, otherClubId, 'Lab hours');
  return { b, admin, clubFor, poster, clubId, postId, otherClubId, otherPostId };
}

/** @param {any} body */
const ids = (body) => body.items.map((/** @type {any} */ p) => p.postId);

describe('clubs.v1 off: Phase 15B categories and status (Phase 26C follow-up)', () => {
  /** @type {Awaited<ReturnType<typeof setUp>>} */
  let t;
  beforeAll(async () => {
    t = await setUp({ CLUBS_ENABLED: 'false' });
  }, HOOK_TIMEOUT_MS * 2);
  afterAll(async () => t?.b.stop(), HOOK_TIMEOUT_MS);

  it('club page, feed, my club access and admin read the old category', async () => {
    const reader = await t.b.signUp();
    const page = await t.b.call('GET', `/v1/clubs/${t.clubId}`, { token: reader.token });
    expect(page.status).toBe(200);
    expect(JSON.stringify(page.body)).toContain('"category":"drama"');
    expect(JSON.stringify(page.body)).not.toContain('"cultural"');
    const feed = await t.b.call('GET', '/v1/feed', { token: reader.token });
    const card = feed.body.items.find((/** @type {any} */ p) => p.postId === t.postId);
    expect(card.club.category).toBe('drama');
    const mine = await t.b.call('GET', '/v1/me/club-access', { token: t.poster.token });
    expect(mine.body.grants[0].club.category).toBe('drama');
    const adminClub = await t.b.call('GET', `/v1/admin/clubs?q=Footlights`, { token: t.admin });
    expect(adminClub.body.items[0]).toMatchObject({ category: 'drama', status: 'active' });
  });

  it('an approved request in an old category is stored remapped but shown as asked', async () => {
    const user = await t.b.signUp();
    await t.b.activateProfile(user);
    const club = await t.clubFor(user, 'Debaters', 'debate');
    const [row] = await t.b.infra.admin`SELECT category, legacy_category FROM clubs.clubs
      WHERE id = ${club}`;
    expect(row).toMatchObject({ category: 'literary', legacy_category: 'debate' });
    const mine = await t.b.call('GET', '/v1/me/club-access', { token: user.token });
    expect(mine.body.grants[0].club.category).toBe('debate');
  });

  it('?category=drama filters exactly as before; the new value matches nothing', async () => {
    const reader = await t.b.signUp();
    const drama = await t.b.call('GET', '/v1/feed?category=drama', { token: reader.token });
    expect(drama.status).toBe(200);
    expect(ids(drama.body)).toEqual([t.postId]);
    const tech = await t.b.call('GET', '/v1/feed?category=tech', { token: reader.token });
    expect(ids(tech.body)).toEqual([t.otherPostId]);
  });

  it('a hidden club reads "hidden" to admin, and status=hidden lists it', async () => {
    const hide = await t.b.call('POST', `/v1/admin/clubs/${t.otherClubId}/visibility`, {
      token: t.admin,
      body: { hidden: true, note: 'Test.' },
    });
    expect(hide.status).toBe(200);
    expect(hide.body.status).toBe('hidden');
    const [row] = await t.b.infra.admin`SELECT status FROM clubs.clubs WHERE id = ${t.otherClubId}`;
    expect(row.status).toBe('suspended');
    const list = await t.b.call('GET', '/v1/admin/clubs?status=hidden', { token: t.admin });
    expect(list.status).toBe(200);
    expect(list.body.items.map((/** @type {any} */ c) => c.clubId)).toContain(t.otherClubId);
    expect(list.body.items.every((/** @type {any} */ c) => c.status === 'hidden')).toBe(true);
    const shown = await t.b.call('POST', `/v1/admin/clubs/${t.otherClubId}/visibility`, {
      token: t.admin,
      body: { hidden: false, note: 'Test.' },
    });
    expect(shown.body.status).toBe('active');
  });

  it('clubs.tick recomputes drifted follower and post counters', async () => {
    const sql = t.b.infra.admin;
    await sql`UPDATE clubs.clubs SET follower_count = 41, post_count = 99 WHERE id = ${t.clubId}`;
    await t.b.app.platform.jobs.add('clubs.tick', {});
    const row = await eventually(async () => {
      const [r] = await sql`SELECT follower_count, post_count FROM clubs.clubs
        WHERE id = ${t.clubId}`;
      return r.follower_count === 41 ? null : r;
    }, WAIT_MS);
    expect(row).toMatchObject({ follower_count: 0, post_count: 1 });
  });
});

describe('clubs.v1 on: the new categories and statuses', () => {
  /** @type {Awaited<ReturnType<typeof setUp>>} */
  let t;
  beforeAll(async () => {
    t = await setUp({ CLUBS_ENABLED: 'true' });
  }, HOOK_TIMEOUT_MS * 2);
  afterAll(async () => t?.b.stop(), HOOK_TIMEOUT_MS);

  it('club page, feed and admin read the new category; filters use it', async () => {
    const reader = await t.b.signUp();
    const page = await t.b.call('GET', `/v1/clubs/${t.clubId}`, { token: reader.token });
    expect(JSON.stringify(page.body)).toContain('"category":"cultural"');
    const feed = await t.b.call('GET', '/v1/feed?category=cultural', { token: reader.token });
    expect(ids(feed.body)).toEqual([t.postId]);
    expect(feed.body.items[0].club.category).toBe('cultural');
    const adminClub = await t.b.call('GET', `/v1/admin/clubs?q=Footlights`, { token: t.admin });
    expect(adminClub.body.items[0].category).toBe('cultural');
  });

  it('a hidden club reads "suspended"', async () => {
    const hide = await t.b.call('POST', `/v1/admin/clubs/${t.otherClubId}/visibility`, {
      token: t.admin,
      body: { hidden: true, note: 'Test.' },
    });
    expect(hide.body.status).toBe('suspended');
    const list = await t.b.call('GET', '/v1/admin/clubs?status=suspended', { token: t.admin });
    expect(list.body.items.map((/** @type {any} */ c) => c.clubId)).toContain(t.otherClubId);
  });
});
