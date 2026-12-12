// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { GOSSIP_ENV, gossipHelpers } from '../gossip/helpers.js';
import { startBackend } from '../phase10/harness.js';

const GUIDELINES = '2026-12-draft';
const DAY = 86_400_000;
/** Fields that would name a person, or say where an event is, anywhere in a feed v2 answer. */
const FORBIDDEN_KEYS = [
  'authorId',
  'author',
  'posterId',
  'poster',
  'createdBy',
  'userId',
  'publicId',
  'email',
  'phone',
  'likedBy',
  'likers',
  'followers',
  'address',
  'addressSealed',
  'hostId',
  'lat',
  'lng',
];

/**
 * Every key in a JSON value, with its path. @param {unknown} value @param {string} [path]
 * @returns {string[]}
 */
function keysOf(value, path = '$') {
  if (Array.isArray(value)) return value.flatMap((v, i) => keysOf(v, `${path}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => [
      `${path}.${k}`,
      ...keysOf(v, `${path}.${k}`),
    ]);
  }
  return [];
}

/** @param {unknown} body */
function leaks(body) {
  return keysOf(body).filter((p) =>
    FORBIDDEN_KEYS.includes(/** @type {string} */ (p.split('.').at(-1))),
  );
}

/**
 * Phase 25 (ADRs 0122–0128): likes, saves, follows, the pending-profile rules, the unified feed
 * (tabs, mixing, cursor), highlights, and that no answer names a person or an address.
 */
describe('feed v2 (Phase 25)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof gossipHelpers>} */
  let g;
  /** @type {string} */
  let mod;
  /** @type {any} */
  let poster;
  /** @type {string} */
  let clubId;
  /** @type {any} */
  let poster2;
  /** @type {string} */
  let club2;
  /** @type {Record<string, string>} */
  const ids = {};
  /** @type {string[]} */
  const gossipIds = [];

  /** @param {any} user @param {string} name */
  async function clubFor(user, name) {
    const asked = await b.call('POST', '/v1/club-access/requests', {
      token: user.token,
      body: {
        proposed: { name, category: 'tech' },
        roleInClub: 'Secretary',
        clubLink: 'https://www.instagram.com/club',
        coordinatorName: 'Prof. Rao',
        coordinatorEmail: 'rao@college.example.edu',
        guidelinesVersion: GUIDELINES,
        turnstileToken: 'dev',
      },
    });
    expect(asked.status).toBe(201);
    await b.call('POST', `/v1/admin/club-requests/${asked.body.requestId}/decision`, {
      token: mod,
      body: { decision: 'approve', reason: 'Checked.' },
    });
    const mine = await b.call('GET', '/v1/me/club-access', { token: user.token });
    return /** @type {string} */ (mine.body.grants[0].club.clubId);
  }

  /** @param {any} user @param {string} club @param {Record<string, unknown>} body */
  async function published(user, club, body) {
    const created = await b.call('POST', `/v1/clubs/${club}/posts`, {
      token: user.token,
      body: { kind: 'update', ...body },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    if (created.body.status !== 'published') {
      const ok = await b.call('POST', `/v1/admin/posts/${created.body.postId}/decision`, {
        token: mod,
        body: { decision: 'approve', reason: 'Fine.' },
      });
      expect(ok.status).toBe(200);
    }
    return /** @type {string} */ (created.body.postId);
  }

  /** @param {number} days @param {string} title */
  const event = (days, title) => ({
    kind: 'event',
    body: title,
    event: { title, startsAt: new Date(Date.now() + days * DAY).toISOString() },
  });

  /** An active reader (profile complete). */
  async function reader() {
    const user = await b.signUp();
    await b.activateProfile(user);
    return user;
  }

  beforeAll(async () => {
    b = await startBackend({
      ...GOSSIP_ENV,
      FEED_CACHE_SECONDS: '0',
      CLUB_POSTS_PER_DAY: '40',
      FEED_V2_ENABLED: 'true',
      CLUB_LIKES_PER_HOUR: '10',
    });
    g = gossipHelpers(b);
    mod = await (await b.createStaff('moderator')).login();
    poster = await b.signUp();
    clubId = await clubFor(poster, 'Robotics');
    poster2 = await b.signUp();
    club2 = await clubFor(poster2, 'Chess');
    for (let i = 0; i < 9; i += 1) {
      ids[`u${i}`] = await published(poster, clubId, { body: `Robotics update ${i}` });
    }
    ids.chess = await published(poster2, club2, { body: 'Chess update' });
    ids.soon = await published(poster, clubId, event(0.2, 'Demo day'));
    ids.later = await published(poster, clubId, event(9, 'Hackathon'));
    // Gossip: three live posts.
    const author = await g.gossipUser();
    for (const text of ['the canteen samosa is back', 'library wifi works today', 'rain again']) {
      const { id, row } = await g.postAndSettle(author, text);
      expect(row.status).toBe('live');
      gossipIds.push(id);
    }
  }, HOOK_TIMEOUT_MS * 3);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {any} user @param {string} [query] */
  const v2 = (user, query = '') => b.call('GET', `/v1/feed/v2${query}`, { token: user.token });

  it('likes: count only, idempotent, never who; pending profiles are refused', async () => {
    const a = await reader();
    const c = await reader();
    const liked = await b.call('POST', `/v1/feed/posts/${ids.u0}/like`, { token: a.token });
    expect(liked.status, JSON.stringify(liked.body)).toBe(200);
    expect(liked.body).toEqual({ liked: true, likeCount: 1 });
    const again = await b.call('POST', `/v1/feed/posts/${ids.u0}/like`, { token: a.token });
    expect(again.body.likeCount).toBe(1);
    await b.call('POST', `/v1/feed/posts/${ids.u0}/like`, { token: c.token });
    const seen = await v2(c, '?tab=clubs&limit=50');
    const item = seen.body.items.find((/** @type {any} */ i) => i.post?.postId === ids.u0);
    expect(item.post.likeCount).toBe(2);
    expect(item.post.liked).toBe(true);
    expect(leaks(seen.body)).toEqual([]);
    const unliked = await b.call('DELETE', `/v1/feed/posts/${ids.u0}/like`, { token: a.token });
    expect(unliked.body).toEqual({ liked: false, likeCount: 1 });

    const pending = await b.signUp();
    for (const [method, path] of [
      ['POST', `/v1/feed/posts/${ids.u1}/like`],
      ['POST', `/v1/feed/posts/${ids.soon}/interest`],
      ['POST', `/v1/clubs/${clubId}/follow`],
    ]) {
      const res = await b.call(/** @type {any} */ (method), path, { token: pending.token });
      expect(res.status, path).toBe(409);
      expect(res.body.error.code).toBe('PROFILE_INCOMPLETE');
    }
    // A pending profile can still read, save and hide.
    expect((await v2(pending)).status).toBe(200);
    const saved = await b.call('POST', `/v1/feed/posts/${ids.u1}/save`, { token: pending.token });
    expect(saved.status).toBe(200);
    expect(saved.body.saved).toBe(true);
    const mine = await b.call('GET', '/v1/me/saved-events', { token: pending.token });
    expect(mine.body.items.map((/** @type {any} */ p) => p.postId)).toContain(ids.u1);
    const hidden = await b.call('POST', `/v1/clubs/${club2}/mute`, { token: pending.token });
    expect([200, 204]).toContain(hidden.status);
  });

  it('likes are limited per person per hour (fail closed)', async () => {
    const a = await reader();
    const codes = [];
    for (const id of Object.values(ids)) {
      codes.push((await b.call('POST', `/v1/feed/posts/${id}/like`, { token: a.token })).status);
    }
    expect(codes.length).toBe(12);
    expect(codes.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(codes.slice(10)).toEqual([429, 429]);
  });

  it('follows: count on the club page, never who; follow clears a mute and mute clears a follow', async () => {
    const a = await reader();
    await b.call('POST', `/v1/clubs/${club2}/mute`, { token: a.token });
    const followed = await b.call('POST', `/v1/clubs/${club2}/follow`, { token: a.token });
    expect(followed.status, JSON.stringify(followed.body)).toBe(200);
    expect(followed.body).toMatchObject({ following: true, followerCount: 1 });
    const page = await b.call('GET', `/v1/clubs/${club2}`, { token: a.token });
    expect(page.body).toMatchObject({ following: true, followerCount: 1, muted: false });
    expect(leaks(page.body)).toEqual([]);
    const list = await b.call('GET', '/v1/me/followed-clubs', { token: a.token });
    expect(list.body.items.map((/** @type {any} */ c) => c.clubId)).toEqual([club2]);
    await b.call('POST', `/v1/clubs/${club2}/mute`, { token: a.token });
    const after = await b.call('GET', `/v1/clubs/${club2}`, { token: a.token });
    expect(after.body).toMatchObject({ following: false, followerCount: 0 });
  });

  it('followed clubs rank higher in For You', async () => {
    const a = await reader();
    await b.call('POST', `/v1/clubs/${club2}/follow`, { token: a.token });
    const page = await v2(a, '?limit=5');
    const clubIds = page.body.items
      .filter((/** @type {any} */ i) => i.post)
      .map((/** @type {any} */ i) => i.post.club.clubId);
    expect(clubIds[0]).toBe(club2);
  });

  it('For You mixes club posts, events and gossip; at most 2 gossip in a row; cursor pages are stable and complete', async () => {
    const a = await reader();
    /** @type {any[]} */
    const all = [];
    /** @type {string | null} */
    let cursor = null;
    for (let i = 0; i < 10; i += 1) {
      const res = await v2(a, `?limit=4${cursor ? `&cursor=${cursor}` : ''}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      all.push(...res.body.items);
      cursor = res.body.nextCursor;
      if (!cursor) break;
    }
    expect(cursor).toBeNull();
    const keys = all.map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
    const types = all.map((i) => i.type);
    expect(types).toContain('club_post');
    expect(types).toContain('club_event');
    expect(types).toContain('gossip');
    expect(types.join(',')).not.toMatch(/gossip,gossip,gossip/);
    for (const id of [...Object.values(ids)]) {
      expect(keys).toContain(`p:${id}`);
    }
    expect(leaks(all)).toEqual([]);
    for (const item of all.filter((i) => i.type === 'gossip')) {
      expect(Object.keys(item.gossip).sort()).toEqual(
        ['body', 'id', 'mine', 'myReaction', 'nickname', 'postedAt', 'reactions'].sort(),
      );
    }
    // A tampered cursor is refused.
    expect((await v2(a, '?cursor=f1_zz_zz_n_n_n_n_0_0')).status).toBe(400);
    expect((await v2(a, '?tab=clubs&cursor=fabc_n_n_n_n_n_n_0_0')).status).toBe(400);
  });

  it('tabs: Events soonest first (no gossip), Clubs (no gossip), Gossip (only gossip)', async () => {
    const a = await reader();
    const events = await v2(a, '?tab=events&limit=20');
    expect(events.status).toBe(200);
    expect(events.body.items.map((/** @type {any} */ i) => i.key)).toEqual([
      `p:${ids.soon}`,
      `p:${ids.later}`,
    ]);
    const clubs = await v2(a, '?tab=clubs&limit=50');
    expect(clubs.body.items.every((/** @type {any} */ i) => i.type !== 'gossip')).toBe(true);
    const gossip = await v2(a, '?tab=gossip&limit=20');
    expect(gossip.body.items.length).toBeGreaterThanOrEqual(3);
    expect(gossip.body.items.every((/** @type {any} */ i) => i.type === 'gossip')).toBe(true);
    expect(leaks([events.body, clubs.body, gossip.body])).toEqual([]);
  });

  it('highlights: today, club stories (followed first), tea of the day, suggestions; no people', async () => {
    const a = await reader();
    await b.call('POST', `/v1/clubs/${club2}/follow`, { token: a.token });
    await b.call('PUT', `/v1/gossip/posts/${gossipIds[1]}/reaction`, {
      token: a.token,
      body: { reaction: 'coffee' },
    });
    // "Today" is India time; make sure Demo day falls in it whatever the clock says.
    await b.infra.admin`UPDATE clubs.posts SET starts_at = now() + interval '1 minute'
      WHERE id = ${ids.soon}`;
    const res = await b.call('GET', '/v1/feed/highlights', { token: a.token });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const kinds = res.body.stories.map((/** @type {any} */ s) => s.id);
    expect(kinds).toContain('today');
    const clubStories = res.body.stories.filter((/** @type {any} */ s) => s.kind === 'club');
    expect(clubStories[0].club.clubId).toBe(club2);
    expect(kinds).toContain('tea');
    expect(res.body.happeningToday.map((/** @type {any} */ i) => i.key)).toContain(`p:${ids.soon}`);
    expect(res.body.trendingTea.length).toBeGreaterThan(0);
    // I follow Chess; Robotics is suggested with its follower count.
    expect(res.body.clubsToFollow.map((/** @type {any} */ c) => c.clubId)).toContain(clubId);
    expect(res.body.clubsToFollow.map((/** @type {any} */ c) => c.clubId)).not.toContain(club2);
    expect(leaks(res.body)).toEqual([]);
  });

  it('demo clubs never appear in suggestions or stories', async () => {
    await b.infra.admin`UPDATE clubs.clubs SET demo = true WHERE id = ${clubId}`;
    try {
      const a = await reader();
      const res = await b.call('GET', '/v1/feed/highlights', { token: a.token });
      expect(res.body.clubsToFollow.map((/** @type {any} */ c) => c.clubId)).not.toContain(clubId);
      const clubStories = res.body.stories.filter((/** @type {any} */ s) => s.kind === 'club');
      expect(clubStories.map((/** @type {any} */ s) => s.club.clubId)).not.toContain(clubId);
    } finally {
      await b.infra.admin`UPDATE clubs.clubs SET demo = false WHERE id = ${clubId}`;
    }
  });

  it('export and erasure cover likes, saves and follows', async () => {
    const a = await reader();
    await b.call('POST', `/v1/feed/posts/${ids.chess}/like`, { token: a.token });
    await b.call('POST', `/v1/feed/posts/${ids.chess}/save`, { token: a.token });
    await b.call('POST', `/v1/clubs/${club2}/follow`, { token: a.token });
    const counts = async () => {
      const [r] = await b.infra.admin`SELECT
        (SELECT count(*)::int FROM clubs.post_likes WHERE user_id = ${a.id}) AS likes,
        (SELECT count(*)::int FROM clubs.post_saves WHERE user_id = ${a.id}) AS saves,
        (SELECT count(*)::int FROM clubs.follows WHERE user_id = ${a.id}) AS follows`;
      return r;
    };
    expect(await counts()).toEqual({ likes: 1, saves: 1, follows: 1 });
    const exported = await b.call('GET', '/v1/me/export', { token: a.token });
    expect(exported.status).toBe(200);
    const text = JSON.stringify(exported.body);
    for (const key of ['"liked"', '"saved"', '"following"']) expect(text).toContain(key);
    expect(text).toContain(ids.chess);
    expect((await b.call('DELETE', '/v1/me', { token: a.token })).status).toBeLessThan(300);
    await expect
      .poll(async () => counts(), { timeout: 30_000 })
      .toEqual({ likes: 0, saves: 0, follows: 0 });
  });

  it('the flag off: feed v2 and highlights are refused, the old feed still works', async () => {
    const a = await reader();
    const admin = await (await b.createStaff('admin')).login();
    const off = await b.call('PUT', '/v1/admin/flags/feed.v2', {
      token: admin,
      body: { enabled: false, rules: [] },
    });
    expect(off.status).toBe(200);
    try {
      const res = await v2(a);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FEATURE_DISABLED');
      const rail = await b.call('GET', '/v1/feed/highlights', { token: a.token });
      expect(rail.body.error.code).toBe('FEATURE_DISABLED');
      expect((await b.call('GET', '/v1/feed', { token: a.token })).status).toBe(200);
      const config = await b.call('GET', '/v1/config', { token: a.token });
      expect(config.body.flags['feed.v2']).toBe(false);
    } finally {
      await b.call('PUT', '/v1/admin/flags/feed.v2', {
        token: admin,
        body: { enabled: true, rules: [] },
      });
    }
  });
});
