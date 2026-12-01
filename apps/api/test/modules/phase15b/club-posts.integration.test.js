// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { jpegWithGps } from '../media/images.js';
import { startBackend, WAIT_MS } from '../phase10/harness.js';

const GUIDELINES = '2026-12-draft';

/**
 * Phase 15B, Stage 2 (ADR 0044): club posts. Checks, pre-moderation, edits with history,
 * the daily limit, privacy (no poster in any user response), staff review, reports, deletion
 * with legal retention and holds, account deletion and the lawful `clubs` scope.
 */
describe('club posts (Phase 15B, Stage 2)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {string} */
  let mod;
  /** @type {string} */
  let adminToken;

  beforeAll(async () => {
    b = await startBackend({ CLUB_POSTS_PER_DAY: '6', CLUB_PREMOD_POSTS: '3' });
    mod = await (await b.createStaff('moderator')).login();
    adminToken = await (await b.createStaff('admin')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** A student who posts for a new club; returns the student and the club id. @param {string} name */
  async function posterOf(name) {
    const user = await b.signUp();
    const asked = await b.call('POST', '/v1/club-access/requests', {
      token: user.token,
      body: {
        proposed: { name, category: 'tech', about: 'We build things.' },
        roleInClub: 'Secretary',
        clubLink: 'https://www.instagram.com/northfield.tech',
        coordinatorName: 'Prof. Rao',
        coordinatorEmail: 'rao@northfield.example.edu',
        guidelinesVersion: GUIDELINES,
        turnstileToken: 'dev',
      },
    });
    expect(asked.status).toBe(201);
    const decided = await b.call(
      'POST',
      `/v1/admin/club-requests/${asked.body.requestId}/decision`,
      {
        token: mod,
        body: { decision: 'approve', reason: 'Checked.' },
      },
    );
    expect(decided.status).toBe(200);
    const mine = await b.call('GET', '/v1/me/club-access', { token: user.token });
    return { user, clubId: /** @type {string} */ (mine.body.grants[0].club.clubId) };
  }

  /** An approved post image. @param {any} user @param {string} clubId */
  async function image(user, clubId) {
    const bytes = await jpegWithGps({ width: 600, height: 400 });
    const created = await b.call('POST', `/v1/clubs/${clubId}/post-uploads`, {
      token: user.token,
      body: { file: { contentType: 'image/jpeg', sizeBytes: bytes.length } },
    });
    expect(created.status).toBe(201);
    const put = await fetch(created.body.url, {
      method: 'PUT',
      headers: created.body.headers,
      body: bytes,
    });
    expect(put.status).toBe(200);
    const confirmed = await b.call('POST', `/v1/media/uploads/${created.body.uploadId}/confirm`, {
      token: user.token,
      body: {},
    });
    expect(confirmed.status).toBeLessThan(300);
    return /** @type {string} */ (created.body.uploadId);
  }

  /** @param {any} user @param {string} clubId @param {Record<string, unknown>} body */
  const post = (user, clubId, body) =>
    b.call('POST', `/v1/clubs/${clubId}/posts`, {
      token: user.token,
      body: { kind: 'update', ...body },
    });

  /** @param {any} user @param {string} postId */
  const myPost = async (user, postId) => {
    const mine = await b.call('GET', '/v1/me/club-posts', { token: user.token });
    return mine.body.items.find((/** @type {any} */ p) => p.postId === postId);
  };

  /** @param {string} postId @param {'approve' | 'hold' | 'reject'} decision */
  const decide = (postId, decision, reason = 'Looks fine.') =>
    b.call('POST', `/v1/admin/posts/${postId}/decision`, {
      token: mod,
      body: { decision, reason },
    });

  it('the first 3 posts are reviewed, then posts publish; an image waits for its check', async () => {
    const { user, clubId } = await posterOf('Robotics');
    const uploadId = await image(user, clubId);
    const first = await post(user, clubId, {
      body: 'Robotics night on Friday. Details https://northfield.example.edu/robotics',
      imageUploadIds: [uploadId],
    });
    expect(first.status).toBe(201);
    expect(['processing', 'in_review']).toContain(first.body.status);
    expect(first.body.links).toEqual([
      { url: 'https://northfield.example.edu/robotics', host: 'northfield.example.edu' },
    ]);
    await eventually(async () => {
      const p = await myPost(user, first.body.postId);
      return p?.status === 'in_review' && p.images.length === 1 ? p : null;
    }, WAIT_MS);
    const queue = await b.call('GET', '/v1/admin/post-reviews', { token: mod });
    const queued = queue.body.items.find((/** @type {any} */ p) => p.postId === first.body.postId);
    expect(queued.reviewReasons).toEqual(['first_posts']);
    expect((await decide(first.body.postId, 'approve')).body.status).toBe('published');

    for (const n of [2, 3]) {
      const next = await post(user, clubId, { body: `Update ${n}` });
      expect(next.body.status).toBe('in_review');
      expect((await decide(next.body.postId, 'approve')).status).toBe(200);
    }
    const fourth = await post(user, clubId, { body: 'Update 4' });
    expect(fourth.body.status).toBe('published');
    expect(fourth.body.publishedAt).not.toBeNull();
  }, 120_000);

  it('refuses http links, shorteners and more than 2 links; review words go to a moderator', async () => {
    const { user, clubId } = await posterOf('Quiz');
    const http = await post(user, clubId, { body: 'Register at http://quiz.example.org' });
    expect(http.body.error.code).toBe('LINK_NOT_ALLOWED');
    const short = await post(user, clubId, { body: 'Register https://bit.ly/quiz' });
    expect(short.body.error.code).toBe('LINK_NOT_ALLOWED');
    const many = await post(user, clubId, {
      body: 'https://a.example.org https://b.example.org https://c.example.org',
    });
    expect(many.body.error.code).toBe('LINK_NOT_ALLOWED');
    const shortReg = await post(user, clubId, {
      kind: 'event',
      body: 'Quiz night',
      event: {
        title: 'Quiz night',
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        registrationUrl: 'https://tinyurl.com/quiz',
      },
    });
    expect(shortReg.body.error.code).toBe('LINK_NOT_ALLOWED');
    const beer = await post(user, clubId, { body: 'Free beer at the quiz!' });
    expect(beer.status).toBe(201);
    expect(beer.body.status).toBe('in_review');
    const queue = await b.call('GET', '/v1/admin/post-reviews?limit=50', { token: mod });
    const queued = queue.body.items.find((/** @type {any} */ p) => p.postId === beer.body.postId);
    expect(queued.reviewReasons).toContain('blocked_term');
  }, 60_000);

  it('5-per-day style limit per club, and only the club’s posters may post', async () => {
    const { user, clubId } = await posterOf('Chess');
    for (let i = 0; i < 6; i += 1) {
      expect((await post(user, clubId, { body: `Move ${i}` })).status).toBe(201);
    }
    const seventh = await post(user, clubId, { body: 'Move 7' });
    expect(seventh.body.error.code).toBe('CLUB_DAILY_LIMIT');
    const stranger = await b.signUp();
    const refused = await post(stranger, clubId, { body: 'Hi' });
    expect(refused.body.error.code).toBe('CLUB_ACCESS_REQUIRED');
    const upload = await b.call('POST', `/v1/clubs/${clubId}/post-uploads`, {
      token: stranger.token,
      body: { file: { contentType: 'image/jpeg', sizeBytes: 1000 } },
    });
    expect(upload.body.error.code).toBe('CLUB_ACCESS_REQUIRED');
  }, 60_000);

  it('edits keep every version for staff; an edit that needs review hides the post (D8); holds tell the poster', async () => {
    const { user, clubId } = await posterOf('Photography');
    await b.registerPush(user.token, 'ExponentPushToken[club-poster]');
    const created = await post(user, clubId, {
      kind: 'event',
      body: 'Photo walk',
      event: {
        title: 'Photo walk',
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        venue: 'Main gate',
        registrationUrl: 'https://photo.example.org/walk',
      },
    });
    expect(created.status).toBe(201);
    expect(created.body.event.registration).toEqual({
      url: 'https://photo.example.org/walk',
      host: 'photo.example.org',
    });
    await decide(created.body.postId, 'approve');
    const path = `/v1/clubs/${clubId}/posts/${created.body.postId}`;
    const clean = await b.call('PATCH', path, {
      token: user.token,
      body: { body: 'Photo walk, bring a camera' },
    });
    expect(clean.status).toBe(200);
    expect(clean.body.status).toBe('published');
    expect(clean.body.editedAt).not.toBeNull();
    const flagged = await b.call('PATCH', path, {
      token: user.token,
      body: { body: 'Photo walk, vodka after' },
    });
    expect(flagged.body.status).toBe('in_review');

    const history = await b.call('GET', `/v1/admin/posts/${created.body.postId}/history`, {
      token: adminToken,
    });
    expect(history.status).toBe(200);
    expect(history.body.author).toEqual({ type: 'user', userId: user.publicId });
    expect(history.body.versions.map((/** @type {any} */ v) => v.snapshot.body)).toEqual([
      'Photo walk',
      'Photo walk, bring a camera',
      'Photo walk, vodka after',
    ]);
    // Who wrote a post is an admin decision; moderators review without it.
    const asMod = await b.call('GET', `/v1/admin/posts/${created.body.postId}/history`, {
      token: mod,
    });
    expect(asMod.status).toBe(403);

    const held = await decide(created.body.postId, 'hold', 'Please remove the alcohol.');
    expect(held.body.status).toBe('held');
    await eventually(
      () =>
        b.pushes.find(
          (p) =>
            p.token === 'ExponentPushToken[club-poster]' && p.data.type === 'club.post_moderated',
        ) ?? null,
      WAIT_MS,
    );
    const mine = await myPost(user, created.body.postId);
    expect(mine).toMatchObject({ status: 'held', reviewReason: 'Please remove the alcohol.' });
    const rejected = await decide(created.body.postId, 'reject', 'Not allowed.');
    expect(rejected.status).toBe(200);
    const late = await b.call('PATCH', path, { token: user.token, body: { body: 'Fixed' } });
    expect(late.body.error.code).toBe('POST_NOT_EDITABLE');
  }, 90_000);

  it('no response a user or moderator sees names the poster', async () => {
    const { user, clubId } = await posterOf('Astronomy');
    const created = await post(user, clubId, { body: 'Stargazing tonight' });
    const views = [
      created.body,
      (await b.call('GET', '/v1/me/club-posts', { token: user.token })).body,
      (await b.call('GET', '/v1/admin/post-reviews?limit=50', { token: mod })).body,
      (await b.call('GET', `/v1/admin/posts?clubId=${clubId}`, { token: mod })).body,
      (await b.call('GET', `/v1/clubs/${clubId}`, { token: (await b.signUp()).token })).body,
    ];
    for (const view of views) {
      const json = JSON.stringify(view);
      expect(json).not.toContain(user.publicId);
      expect(json).not.toContain(user.id);
    }
  }, 60_000);

  it('a report disables a post at once (intimate image), and admin removal keeps it for the legal period', async () => {
    const { user, clubId } = await posterOf('Drama Circle');
    const created = await post(user, clubId, { body: 'Rehearsal photos' });
    await decide(created.body.postId, 'approve');
    const reporter = await b.signUp();
    const report = await b.call('POST', '/v1/reports/content', {
      token: reporter.token,
      body: { targetType: 'post', targetId: created.body.postId, category: 'intimate_image' },
    });
    expect(report.status).toBe(201);
    await eventually(async () => {
      const [row] = await b.infra.admin`SELECT disabled_at FROM clubs.posts
        WHERE id = ${created.body.postId}`;
      return row?.disabled_at ? true : null;
    }, WAIT_MS);
    expect((await myPost(user, created.body.postId)).status).toBe('hidden');

    const removed = await b.call(
      'POST',
      `/v1/admin/content-reports/${report.body.reportId}/actions`,
      {
        token: adminToken,
        body: { action: 'remove', note: 'Removed: private photos.' },
      },
    );
    expect(removed.status).toBe(200);
    const [row] = await b.infra.admin`SELECT deleted_at, purge_after FROM clubs.posts
      WHERE id = ${created.body.postId}`;
    expect(row?.deleted_at).not.toBeNull();
    const days = (row?.purge_after.getTime() - row?.deleted_at.getTime()) / 86_400_000;
    expect(Math.round(days)).toBe(180);
    // Reports name the post and the club, never a person.
    const listed = await b.call('GET', '/v1/admin/content-reports?status=actioned', {
      token: mod,
    });
    expect(JSON.stringify(listed.body)).not.toContain(user.publicId);
  }, 90_000);

  it('deleted posts are erased after the legal period unless a legal hold applies', async () => {
    const held = await posterOf('Debate Union');
    const free = await posterOf('Film Club');
    const kept = await post(held.user, held.clubId, { body: 'Kept under a hold' });
    const gone = await post(free.user, free.clubId, { body: 'Erased on time' });
    for (const [p, owner] of /** @type {const} */ ([
      [kept, held],
      [gone, free],
    ])) {
      const del = await b.call('DELETE', `/v1/clubs/${owner.clubId}/posts/${p.body.postId}`, {
        token: owner.user.token,
      });
      expect(del.status).toBe(200);
    }
    expect(await myPost(free.user, gone.body.postId)).toBeUndefined();
    const ids = [kept.body.postId, gone.body.postId];
    await b.infra.admin`UPDATE clubs.posts SET purge_after = now() - interval '1 minute'
      WHERE id = ANY(${ids})`;
    const staffId = (await b.infra.admin`SELECT id FROM admin.admin_users LIMIT 1`)[0]?.id;
    await b.app.boot.apis.get('identity').placeLegalHold(held.user.id, {
      reason: 'Police request',
      reference: 'LR-1',
      staffId,
    });
    await b.app.platform.jobs.add('clubs.tick', {});
    await eventually(async () => {
      const rows = await b.infra.admin`SELECT id FROM clubs.posts WHERE id = ${gone.body.postId}`;
      return rows.length === 0 || null;
    }, WAIT_MS);
    const left = await b.infra.admin`SELECT id FROM clubs.posts WHERE id = ${kept.body.postId}`;
    expect(left).toHaveLength(1);
  }, 90_000);

  it('account deletion erases the link to the person; the lawful clubs scope returns every version', async () => {
    const { user, clubId } = await posterOf('Music Society');
    const created = await post(user, clubId, { body: 'Open mic' });
    await b.call('PATCH', `/v1/clubs/${clubId}/posts/${created.body.postId}`, {
      token: user.token,
      body: { body: 'Open mic, 6 pm' },
    });
    const clubs = b.app.boot.apis.get('clubs');
    const lawful = await clubs.lawfulExport(user.id);
    expect(lawful.posts).toHaveLength(1);
    expect(lawful.posts[0].versions).toHaveLength(2);
    expect(lawful.grants).toHaveLength(1);
    expect(JSON.stringify(lawful)).not.toContain('rao@northfield');

    const deleted = await b.call('DELETE', '/v1/me', { token: user.token });
    expect(deleted.status).toBeLessThan(300);
    await eventually(async () => {
      const [row] = await b.infra.admin`SELECT author_user_id FROM clubs.posts
        WHERE id = ${created.body.postId}`;
      return row?.author_user_id === '00000000-0000-0000-0000-000000000000' ? true : null;
    }, WAIT_MS);
    const edits = await b.infra.admin`SELECT editor_user_id FROM clubs.post_edits
      WHERE post_id = ${created.body.postId}`;
    expect(edits.every((e) => e.editor_user_id !== user.id)).toBe(true);
    const history = await b.call('GET', `/v1/admin/posts/${created.body.postId}/history`, {
      token: adminToken,
    });
    expect(history.body.author).toEqual({ type: 'user', userId: null });
  }, 90_000);
});
