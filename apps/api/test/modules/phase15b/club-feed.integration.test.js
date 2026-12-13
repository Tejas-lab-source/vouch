// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';

const GUIDELINES = '2026-12-draft';
const OTHER_COLLEGE = '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e71';
const OTHER_DOMAIN = 'eastfield.example.edu';
const DAY = 86_400_000;

/**
 * Phase 15B, Stage 3 (ADR 0045): the feed. Order (pinned → upcoming events → updates), ended
 * events, audience, filters, cursor pages, club pages, "Interested", saved posts, "Hide this
 * club", the flag allowlist (D1), and that no feed response names a poster.
 */
describe('club feed (Phase 15B, Stage 3)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {string} */
  let mod;
  /** @type {any} */
  let poster;
  /** @type {string} */
  let clubId;
  /** @type {any} */
  let otherPoster;
  /** @type {string} */
  let otherClubId;
  /** @type {Record<string, string>} */
  const ids = {};

  /** @param {any} user @param {string} name */
  async function clubFor(user, name) {
    const asked = await b.call('POST', '/v1/club-access/requests', {
      token: user.token,
      body: {
        proposed: { name, category: name === 'Footlights' ? 'cultural' : 'tech' },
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

  /** A published post. @param {any} user @param {string} club @param {Record<string, unknown>} body */
  async function published(user, club, body) {
    const created = await b.call('POST', `/v1/clubs/${club}/posts`, {
      token: user.token,
      body: { kind: 'update', ...body },
    });
    expect(created.status).toBe(201);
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

  beforeAll(async () => {
    // No cache, so each request sees the latest state (the cache has its own test).
    b = await startBackend({ FEED_CACHE_SECONDS: '0', CLUB_POSTS_PER_DAY: '20' });
    await b.infra.admin`INSERT INTO platform.colleges (id, name, email_domains, cluster_id, city)
      SELECT ${OTHER_COLLEGE}, 'Eastfield College', ${[OTHER_DOMAIN]}, cluster_id, 'Mumbai'
      FROM platform.colleges LIMIT 1`;
    mod = await (await b.createStaff('moderator')).login();
    poster = await b.signUp();
    clubId = await clubFor(poster, 'Robotics');
    otherPoster = await b.signUp({ email: `feed-${Date.now()}@${OTHER_DOMAIN}` });
    otherClubId = await clubFor(otherPoster, 'Footlights');

    ids.later = await published(poster, clubId, event(5, 'Hackathon'));
    ids.soon = await published(poster, clubId, event(1, 'Demo day'));
    ids.update1 = await published(poster, clubId, { body: 'New lab hours' });
    ids.collegeOnly = await published(poster, clubId, {
      body: 'Members only meeting',
      audience: 'college',
    });
    ids.ended = await published(poster, clubId, event(3, 'Workshop'));
    await b.infra.admin`UPDATE clubs.posts SET starts_at = now() - interval '2 days',
      ends_at = now() - interval '1 day' WHERE id = ${ids.ended}`;
    ids.otherEvent = await published(otherPoster, otherClubId, event(2, 'Play night'));
    ids.otherCollegeOnly = await published(otherPoster, otherClubId, {
      body: 'Eastfield only',
      audience: 'college',
    });
    ids.pinned = await published(otherPoster, otherClubId, { body: 'Auditions open' });
    const [staff] = await b.infra.admin`SELECT id FROM admin.admin_users LIMIT 1`;
    await b.infra.admin`INSERT INTO clubs.pins (post_id, scope_college_id, pinned_by)
      VALUES (${ids.pinned}, NULL, ${staff?.id})`;
  }, HOOK_TIMEOUT_MS * 2);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {any} user @param {string} [query] */
  const feed = (user, query = '') => b.call('GET', `/v1/feed${query}`, { token: user.token });

  it('orders pinned, then upcoming events soonest first, then updates; hides ended and other-college-only posts', async () => {
    const reader = await b.signUp();
    const res = await feed(reader);
    expect(res.status).toBe(200);
    expect(res.body.pinned.map((/** @type {any} */ p) => p.postId)).toEqual([ids.pinned]);
    expect(res.body.pinned[0].pinned).toBe(true);
    const order = res.body.items.map((/** @type {any} */ p) => p.postId);
    expect(order.slice(0, 3)).toEqual([ids.soon, ids.otherEvent, ids.later]);
    expect(order).toContain(ids.update1);
    expect(order).toContain(ids.collegeOnly);
    expect(order).not.toContain(ids.ended);
    expect(order).not.toContain(ids.otherCollegeOnly);
    expect(order).not.toContain(ids.pinned);
    expect(order.indexOf(ids.update1)).toBeGreaterThan(order.indexOf(ids.later));
  }, 60_000);

  it('filters by kind, category and my college; pages with a cursor without repeats', async () => {
    const reader = await b.signUp();
    const events = await feed(reader, '?kind=event');
    expect(events.body.items.every((/** @type {any} */ p) => p.kind === 'event')).toBe(true);
    const drama = await feed(reader, '?category=cultural');
    expect(drama.body.items.map((/** @type {any} */ p) => p.postId)).toEqual([ids.otherEvent]);
    const mine = await feed(reader, '?scope=college');
    expect(mine.body.items.map((/** @type {any} */ p) => p.postId)).not.toContain(ids.otherEvent);

    /** @type {string[]} */
    const seen = [];
    let cursor = '';
    for (let i = 0; i < 10; i += 1) {
      const page = await feed(reader, `?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
      expect(page.status).toBe(200);
      if (i > 0) expect(page.body.pinned).toEqual([]);
      seen.push(...page.body.items.map((/** @type {any} */ p) => p.postId));
      if (!page.body.nextCursor) break;
      cursor = page.body.nextCursor;
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toEqual(
      (await feed(reader, '?limit=50')).body.items.map((/** @type {any} */ p) => p.postId),
    );
  }, 60_000);

  it('club pages show upcoming, past and updates; "Interested" counts but never lists people', async () => {
    const reader = await b.signUp();
    await b.activateProfile(reader);
    const upcoming = await b.call('GET', `/v1/clubs/${clubId}/posts`, { token: reader.token });
    expect(upcoming.body.items.map((/** @type {any} */ p) => p.postId)).toEqual([
      ids.soon,
      ids.later,
    ]);
    const past = await b.call('GET', `/v1/clubs/${clubId}/posts?when=past`, {
      token: reader.token,
    });
    expect(past.body.items.map((/** @type {any} */ p) => p.postId)).toEqual([ids.ended]);
    expect(past.body.items[0].ended).toBe(true);

    const marked = await b.call('POST', `/v1/feed/posts/${ids.soon}/interest`, {
      token: reader.token,
    });
    expect(marked.body).toEqual({ interested: true, interestCount: 1 });
    const again = await b.call('POST', `/v1/feed/posts/${ids.soon}/interest`, {
      token: reader.token,
    });
    expect(again.body.interestCount).toBe(1);
    const saved = await b.call('GET', '/v1/me/saved-events', { token: reader.token });
    expect(saved.body.items.map((/** @type {any} */ p) => p.postId)).toEqual([ids.soon]);
    expect(saved.body.items[0].interested).toBe(true);
    const unmarked = await b.call('DELETE', `/v1/feed/posts/${ids.soon}/interest`, {
      token: reader.token,
    });
    expect(unmarked.body).toEqual({ interested: false, interestCount: 0 });
    const hidden = await b.call('POST', `/v1/feed/posts/${ids.otherCollegeOnly}/interest`, {
      token: reader.token,
    });
    expect(hidden.status).toBe(404);
  }, 60_000);

  it('"Hide this club" removes it from my feed only, until I show it again', async () => {
    const reader = await b.signUp();
    const muted = await b.call('POST', `/v1/clubs/${otherClubId}/mute`, { token: reader.token });
    expect(muted.body).toEqual({ muted: true });
    const mine = await feed(reader);
    expect(mine.body.items.map((/** @type {any} */ p) => p.postId)).not.toContain(ids.otherEvent);
    expect(mine.body.pinned).toEqual([]);
    const list = await b.call('GET', '/v1/me/muted-clubs', { token: reader.token });
    expect(list.body.items.map((/** @type {any} */ c) => c.clubId)).toEqual([otherClubId]);
    const club = await b.call('GET', `/v1/clubs/${otherClubId}`, { token: reader.token });
    expect(club.body.muted).toBe(true);
    const someoneElse = await feed(await b.signUp());
    expect(someoneElse.body.items.map((/** @type {any} */ p) => p.postId)).toContain(
      ids.otherEvent,
    );
    await b.call('DELETE', `/v1/clubs/${otherClubId}/mute`, { token: reader.token });
    expect((await feed(reader)).body.items.map((/** @type {any} */ p) => p.postId)).toContain(
      ids.otherEvent,
    );
  }, 60_000);

  it('a shared post opens by id; hidden, removed and other-college-only posts do not', async () => {
    const reader = await b.signUp();
    const one = await b.call('GET', `/v1/feed/posts/${ids.later}`, { token: reader.token });
    expect(one.status).toBe(200);
    expect(one.body.club.name).toBe('Robotics');
    const other = await b.call('GET', `/v1/feed/posts/${ids.otherCollegeOnly}`, {
      token: reader.token,
    });
    expect(other.status).toBe(404);
    const hiddenId = await published(poster, clubId, { body: 'Will be hidden' });
    await b.call('POST', `/v1/admin/posts/${hiddenId}/visibility`, {
      token: mod,
      body: { hidden: true, note: 'Off topic.' },
    });
    expect(
      (await b.call('GET', `/v1/feed/posts/${hiddenId}`, { token: reader.token })).status,
    ).toBe(404);
  }, 60_000);

  it('no feed, club or post response names a poster', async () => {
    const reader = await b.signUp();
    const views = [
      (await feed(reader, '?limit=50')).body,
      (await b.call('GET', `/v1/feed/posts/${ids.soon}`, { token: reader.token })).body,
      (await b.call('GET', `/v1/clubs/${clubId}/posts?when=updates`, { token: reader.token })).body,
      (await b.call('GET', `/v1/clubs/${clubId}`, { token: reader.token })).body,
    ];
    for (const view of views) {
      const json = JSON.stringify(view);
      for (const person of [poster, otherPoster]) {
        expect(json).not.toContain(person.publicId);
        expect(json).not.toContain(person.id);
      }
    }
  }, 60_000);

  it('the club.feed flag decides; a users rule allowlists test accounts (D1)', async () => {
    const admin = await (await b.createStaff('admin')).login();
    const tester = await b.signUp();
    const off = await b.call('PUT', '/v1/admin/flags/club.feed', {
      token: admin,
      body: { enabled: true, rules: [{ type: 'users', publicIds: [tester.publicId] }] },
    });
    expect(off.status).toBe(200);
    const stranger = await b.signUp();
    expect((await feed(stranger)).body.error.code).toBe('FEATURE_DISABLED');
    expect((await feed(tester)).status).toBe(200);
    const config = await b.call('GET', '/v1/config', { token: stranger.token });
    expect(config.body.flags['club.feed']).toBe(false);
    const testerConfig = await b.call('GET', '/v1/config', { token: tester.token });
    expect(testerConfig.body.flags['club.feed']).toBe(true);
    await b.call('PUT', '/v1/admin/flags/club.feed', {
      token: admin,
      body: { enabled: true, rules: [] },
    });
    expect((await feed(stranger)).status).toBe(200);
  }, 60_000);
});

describe('club feed cache (Phase 15B, Stage 3)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  beforeAll(async () => {
    b = await startBackend({ FEED_CACHE_SECONDS: '300' });
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  it('my own changes show at once even while the feed is cached', async () => {
    const mod = await (await b.createStaff('moderator')).login();
    const poster = await b.signUp();
    const asked = await b.call('POST', '/v1/club-access/requests', {
      token: poster.token,
      body: {
        proposed: { name: 'Cache Club', category: 'tech' },
        roleInClub: 'Secretary',
        clubLink: 'https://www.instagram.com/cache',
        coordinatorName: 'Prof. Rao',
        coordinatorEmail: 'rao@college.example.edu',
        guidelinesVersion: GUIDELINES,
        turnstileToken: 'dev',
      },
    });
    await b.call('POST', `/v1/admin/club-requests/${asked.body.requestId}/decision`, {
      token: mod,
      body: { decision: 'approve', reason: 'Checked.' },
    });
    const club = (await b.call('GET', '/v1/me/club-access', { token: poster.token })).body.grants[0]
      .club.clubId;
    const created = await b.call('POST', `/v1/clubs/${club}/posts`, {
      token: poster.token,
      body: { kind: 'update', body: 'Cached' },
    });
    await b.call('POST', `/v1/admin/posts/${created.body.postId}/decision`, {
      token: mod,
      body: { decision: 'approve', reason: 'Fine.' },
    });
    const reader = await b.signUp();
    await b.activateProfile(reader);
    const first = await b.call('GET', '/v1/feed', { token: reader.token });
    expect(first.body.items[0].interested).toBe(false);
    await b.call('POST', `/v1/feed/posts/${created.body.postId}/interest`, { token: reader.token });
    const second = await b.call('GET', '/v1/feed', { token: reader.token });
    expect(second.body.items[0].interested).toBe(true);
    await b.call('POST', `/v1/clubs/${club}/mute`, { token: reader.token });
    const third = await b.call('GET', '/v1/feed', { token: reader.token });
    expect(third.body.items).toEqual([]);
  }, 90_000);
});
