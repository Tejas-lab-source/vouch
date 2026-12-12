// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';

const GUIDELINES = '2026-12-draft';

/**
 * Phase 15B, Stage 5: hardening. Authorization across clubs, abuse limits, a revoked poster,
 * unauthenticated access, and the new privacy notice asked for again (owner decision D10).
 */
describe('club feed hardening (Phase 15B, Stage 5)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {string} */
  let mod;
  /** @type {string} */
  let admin;

  beforeAll(async () => {
    b = await startBackend({ FEED_CACHE_SECONDS: '0', CLUB_REQUESTS_PER_DAY: '3' });
    mod = await (await b.createStaff('moderator')).login();
    admin = await (await b.createStaff('admin')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {any} user @param {string} name */
  const ask = (user, name) =>
    b.call('POST', '/v1/club-access/requests', {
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

  /** @param {string} requestId @param {'approve' | 'reject'} decision */
  const decide = (requestId, decision) =>
    b.call('POST', `/v1/admin/club-requests/${requestId}/decision`, {
      token: mod,
      body: { decision, reason: decision === 'approve' ? 'Checked.' : 'No proof.' },
    });

  /** @param {any} user @param {string} name */
  async function posterOf(user, name) {
    const asked = await ask(user, name);
    await decide(asked.body.requestId, 'approve');
    const access = await b.call('GET', '/v1/me/club-access', { token: user.token });
    return access.body.grants.find((/** @type {any} */ g) => g.club.name === name);
  }

  it('every club route needs a session', async () => {
    const id = '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e5f';
    for (const [method, path] of /** @type {const} */ ([
      ['GET', '/v1/feed'],
      ['GET', `/v1/feed/posts/${id}`],
      ['GET', '/v1/clubs'],
      ['GET', `/v1/clubs/${id}`],
      ['GET', `/v1/clubs/${id}/posts`],
      ['GET', '/v1/me/club-access'],
      ['GET', '/v1/me/club-posts'],
      ['GET', '/v1/me/saved-events'],
      ['GET', '/v1/me/muted-clubs'],
      ['POST', `/v1/feed/posts/${id}/interest`],
      ['POST', `/v1/clubs/${id}/mute`],
      ['POST', `/v1/clubs/${id}/posts`],
      ['POST', '/v1/club-access/requests'],
    ])) {
      const res = await b.call(method, path, method === 'POST' ? { body: {} } : {});
      expect([401], `${method} ${path}`).toContain(res.status);
    }
  }, 60_000);

  it('a poster of one club cannot post for, edit or delete in another club', async () => {
    const a = await b.signUp();
    const other = await b.signUp();
    const grantA = await posterOf(a, 'Alpha Club');
    const grantB = await posterOf(other, 'Beta Club');
    const postB = await b.call('POST', `/v1/clubs/${grantB.club.clubId}/posts`, {
      token: other.token,
      body: { kind: 'update', body: 'Beta news' },
    });
    expect(postB.status).toBe(201);
    const asA = { token: a.token };
    expect(
      (
        await b.call('POST', `/v1/clubs/${grantB.club.clubId}/posts`, {
          ...asA,
          body: { kind: 'update', body: 'Not mine' },
        })
      ).body.error.code,
    ).toBe('CLUB_ACCESS_REQUIRED');
    // Even through my own club's path, another club's post is not found.
    const viaMine = `/v1/clubs/${grantA.club.clubId}/posts/${postB.body.postId}`;
    expect(
      (await b.call('PATCH', viaMine, { ...asA, body: { body: 'Hijack' } })).body.error.code,
    ).toBe('NOT_FOUND');
    expect((await b.call('DELETE', viaMine, asA)).body.error.code).toBe('NOT_FOUND');
    // And another club's posts never show in my poster tools.
    const mine = await b.call('GET', `/v1/me/club-posts?clubId=${grantB.club.clubId}`, asA);
    expect(mine.body.items).toEqual([]);
  }, 60_000);

  it('a revoked poster can no longer post or upload', async () => {
    const user = await b.signUp();
    const grant = await posterOf(user, 'Gamma Club');
    const revoked = await b.call('POST', `/v1/admin/club-posters/${grant.grantId}/revoke`, {
      token: admin,
      body: { note: 'Left the club.' },
    });
    expect(revoked.status).toBe(200);
    const post = await b.call('POST', `/v1/clubs/${grant.club.clubId}/posts`, {
      token: user.token,
      body: { kind: 'update', body: 'Still here?' },
    });
    expect(post.body.error.code).toBe('CLUB_ACCESS_REQUIRED');
    const upload = await b.call('POST', `/v1/clubs/${grant.club.clubId}/post-uploads`, {
      token: user.token,
      body: { file: { contentType: 'image/jpeg', sizeBytes: 1000 } },
    });
    expect(upload.body.error.code).toBe('CLUB_ACCESS_REQUIRED');
  }, 60_000);

  it('club access requests are limited per person per day', async () => {
    const user = await b.signUp();
    for (let i = 0; i < 3; i += 1) {
      const asked = await ask(user, `Spam Club ${i}`);
      expect(asked.status).toBe(201);
      await decide(asked.body.requestId, 'reject');
    }
    const fourth = await ask(user, 'Spam Club 4');
    expect(fourth.status).toBe(429);
    expect(fourth.body.error.code).toBe('RATE_LIMITED');
  }, 60_000);

  it('"Interested" toggles are limited per person per hour', async () => {
    const poster = await b.signUp();
    const grant = await posterOf(poster, 'Delta Club');
    const created = await b.call('POST', `/v1/admin/posts`, {
      token: admin,
      body: { clubId: grant.club.clubId, kind: 'update', body: 'Toggle me' },
    });
    const reader = await b.signUp();
    await b.activateProfile(reader);
    const path = `/v1/feed/posts/${created.body.postId}/interest`;
    /** @type {number[]} */
    const statuses = [];
    for (let i = 0; i < 121; i += 1) {
      const res = await b.call(i % 2 === 0 ? 'POST' : 'DELETE', path, { token: reader.token });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 120).every((s) => s === 200)).toBe(true);
    expect(statuses[120]).toBe(429);
  }, 120_000);

  it('a new privacy notice is asked for once at the next sign-in, and recorded (D10)', async () => {
    const user = await b.signUp();
    const fresh = await b.call('GET', '/v1/me/consents/notice', { token: user.token });
    expect(fresh.body).toEqual({
      current: '2026-12-draft-4',
      accepted: '2026-12-draft-4',
      needed: false,
    });
    // A beta account that agreed to the previous notice.
    await b.infra.admin`UPDATE identity.consents SET notice_version = '2026-12-draft'
      WHERE user_id = ${user.id}`;
    const old = await b.call('GET', '/v1/me/consents/notice', { token: user.token });
    expect(old.body).toMatchObject({ accepted: '2026-12-draft', needed: true });
    const wrong = await b.call('POST', '/v1/me/consents/notice', {
      token: user.token,
      body: { noticeVersion: '2026-12-draft' },
    });
    expect(wrong.body.error.code).toBe('VALIDATION_FAILED');
    const agreed = await b.call('POST', '/v1/me/consents/notice', {
      token: user.token,
      body: { noticeVersion: '2026-12-draft-4' },
    });
    expect(agreed.body).toMatchObject({ accepted: '2026-12-draft-4', needed: false });
    const rows = await b.infra.admin`SELECT notice_version, purposes FROM identity.consents
      WHERE user_id = ${user.id} ORDER BY granted_at`;
    expect(rows.map((r) => r.notice_version)).toEqual(['2026-12-draft', '2026-12-draft-4']);
    expect(rows[1]?.purposes).toEqual(rows[0]?.purposes);
  }, 60_000);
});
