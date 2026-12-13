// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend, WAIT_MS } from '../phase10/harness.js';

const GUIDELINES = '2026-12-draft';

/**
 * Phase 15B, Stage 4: the admin side. Post as Vouch, pins (at most 3 per scope, admins only),
 * the club and post panels, roles, and that every staff action is audited.
 */
describe('club admin (Phase 15B, Stage 4)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {string} */
  let mod;
  /** @type {string} */
  let admin;

  beforeAll(async () => {
    b = await startBackend({ FEED_CACHE_SECONDS: '0', CLUB_POSTS_PER_DAY: '20' });
    mod = await (await b.createStaff('moderator')).login();
    admin = await (await b.createStaff('admin')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {Record<string, unknown>} body @param {string} [token] */
  const asVouch = (body, token = admin) =>
    b.call('POST', '/v1/admin/posts', { token, body: { kind: 'update', ...body } });

  /** Whether the audit log has this action for this item (written through the outbox). @param {string} action @param {string} id */
  const audited = (action, id) =>
    eventually(async () => {
      const rows = await b.infra.admin`SELECT 1 FROM admin.audit_log WHERE action = ${action}
        AND target_id = ${id}`;
      return rows.length === 1 ? 1 : null;
    }, WAIT_MS);

  it('Post as Vouch publishes at once as the official club, names no person, and is audited', async () => {
    const created = await asVouch({ body: 'Welcome to the club feed!' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ status: 'published', official: true, pinned: null });
    expect(created.body.club).toMatchObject({ name: 'Vouch', official: true, collegeName: null });
    const reader = await b.signUp();
    const feed = await b.call('GET', '/v1/feed', { token: reader.token });
    expect(feed.body.items.map((/** @type {any} */ p) => p.postId)).toContain(created.body.postId);
    const history = await b.call('GET', `/v1/admin/posts/${created.body.postId}/history`, {
      token: admin,
    });
    expect(history.body.author.type).toBe('staff');
    expect(await audited('club.post_created_by_staff', created.body.postId)).toBe(1);
    expect(await audited('club.post_history_viewed', created.body.postId)).toBe(1);
    // The official club cannot be hidden (Phase 25).
    const hide = await b.call('POST', `/v1/clubs/${created.body.club.clubId}/mute`, {
      token: reader.token,
    });
    expect(hide.status).toBe(403);
    expect(hide.body.error.code).toBe('FORBIDDEN');
    // Link rules still apply to staff.
    const short = await asVouch({ body: 'See https://bit.ly/x' });
    expect(short.body.error.code).toBe('LINK_NOT_ALLOWED');
  }, 60_000);

  it('pins: at most 3 for everyone, shown first; moderators cannot pin, remove or post as Vouch', async () => {
    const ids = [];
    for (let i = 0; i < 4; i += 1) {
      ids.push((await asVouch({ body: `News ${i}` })).body.postId);
    }
    for (const id of ids.slice(0, 3)) {
      const pinned = await b.call('POST', `/v1/admin/posts/${id}/pin`, {
        token: admin,
        body: { scope: 'all' },
      });
      expect(pinned.body.pinned).toBe('all');
      expect(await audited('club.post_pinned', id)).toBe(1);
    }
    const fourth = await b.call('POST', `/v1/admin/posts/${ids[3]}/pin`, {
      token: admin,
      body: { scope: 'all' },
    });
    expect(fourth.body.error.code).toBe('CONFLICT');
    // A Vouch post has no college to pin for.
    const college = await b.call('POST', `/v1/admin/posts/${ids[3]}/pin`, {
      token: admin,
      body: { scope: 'college' },
    });
    expect(college.body.error.code).toBe('CONFLICT');

    const reader = await b.signUp();
    const feed = await b.call('GET', '/v1/feed', { token: reader.token });
    expect(feed.body.pinned.map((/** @type {any} */ p) => p.postId).sort()).toEqual(
      ids.slice(0, 3).sort(),
    );
    const unpinned = await b.call('POST', `/v1/admin/posts/${ids[0]}/unpin`, {
      token: admin,
      body: {},
    });
    expect(unpinned.body.pinned).toBeNull();
    expect(
      (
        await b.call('POST', `/v1/admin/posts/${ids[3]}/pin`, {
          token: admin,
          body: { scope: 'all' },
        })
      ).status,
    ).toBe(200);

    for (const [path, body] of /** @type {const} */ ([
      [`/v1/admin/posts/${ids[1]}/pin`, { scope: 'all' }],
      [`/v1/admin/posts/${ids[1]}/unpin`, {}],
      [`/v1/admin/posts/${ids[1]}/removal`, { reason: 'x' }],
      ['/v1/admin/posts', { kind: 'update', body: 'x' }],
    ])) {
      expect((await b.call('POST', path, { token: mod, body })).status).toBe(403);
    }
  }, 60_000);

  it('a college pin shows only to that college; the post panels list it for moderators', async () => {
    const poster = await b.signUp();
    const asked = await b.call('POST', '/v1/club-access/requests', {
      token: poster.token,
      body: {
        proposed: { name: 'Pin Club', category: 'dance_music' },
        roleInClub: 'Secretary',
        clubLink: 'https://www.instagram.com/pin',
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
    const clubId = (await b.call('GET', '/v1/me/club-access', { token: poster.token })).body
      .grants[0].club.clubId;
    // As the club (admins can post for any club).
    const created = await asVouch({ clubId, body: 'Concert on Friday' });
    expect(created.body.club.name).toBe('Pin Club');
    const pinned = await b.call('POST', `/v1/admin/posts/${created.body.postId}/pin`, {
      token: admin,
      body: { scope: 'college' },
    });
    expect(pinned.body.pinned).toBe('college');
    const sameCollege = await b.call('GET', '/v1/feed', { token: (await b.signUp()).token });
    expect(sameCollege.body.pinned.map((/** @type {any} */ p) => p.postId)).toContain(
      created.body.postId,
    );
    const panel = await b.call('GET', `/v1/admin/posts?clubId=${clubId}`, { token: mod });
    expect(panel.status).toBe(200);
    expect(panel.body.items[0]).toMatchObject({ postId: created.body.postId, pinned: 'college' });
    const panels = await b.call('GET', '/v1/admin/panels', { token: mod });
    const ids = panels.body.items.map((/** @type {any} */ p) => p.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'clubs.club-requests',
        'clubs.post-reviews',
        'clubs.posts',
        'safety.content-reports',
      ]),
    );
    expect(ids).not.toContain('clubs.club-posters');
  }, 60_000);
});
