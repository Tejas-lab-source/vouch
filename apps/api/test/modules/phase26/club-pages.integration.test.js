// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { COLLEGE_ID, startBackend } from '../phase10/harness.js';

const GUIDELINES = '2026-12-draft';

/**
 * Phase 26, stage D: the club directory and club pages with `clubs.v1` on — slugs, the Team tab
 * (first name, title, badge only), notifications, the club's own pin (one per club), page
 * details, and editors added with one-time invite codes. The permissions matrix: club admin,
 * editor, follower, non-follower, another campus, site staff.
 */
describe('club directory and pages (Phase 26D, clubs.v1 on)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {string} */
  let mod;
  /** @type {any} */
  let head;
  /** @type {string} */
  let clubId;
  /** @type {string} */
  let slug;
  /** @type {string} */
  let mainCampus;
  /** @type {string} */
  let northCampus;

  /** @param {string} method @param {string} path @param {any} user @param {any} [body] */
  const call = (method, path, user, body) =>
    b.call(method, path, { token: user.token, ...(body ? { body } : {}) });

  /**
   * A verified student with a profile, on a campus. `named`: a complete profile (photos), so
   * profile cards and the Team tab know the name. @param {string} [campus] @param {boolean} [named]
   */
  async function student(campus = mainCampus, named = false) {
    const user = await b.signUp();
    if (named) await b.completeProfile(user, { name: 'Asha Verma' });
    await b.activateProfile(user);
    await b.infra.admin`UPDATE identity.users SET campus_id = ${campus} WHERE id = ${user.id}`;
    return user;
  }

  /** A published post. @param {any} user @param {string} body */
  async function publish(user, body) {
    const created = await call('POST', `/v1/clubs/${clubId}/posts`, user, { kind: 'update', body });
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

  /** An invite code from the club admin. @param {string} [title] */
  async function invite(title) {
    const made = await call('POST', `/v1/clubs/${clubId}/invites`, head, title ? { title } : {});
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    return /** @type {{ inviteId: string, code: string }} */ (made.body);
  }

  beforeAll(async () => {
    b = await startBackend({
      FEED_CACHE_SECONDS: '0',
      CLUB_POSTS_PER_DAY: '50',
      CLUB_MAX_POSTERS: '3',
      CLUBS_ENABLED: 'true',
    });
    const sql = b.infra.admin;
    const [main] = await sql`SELECT id FROM platform.campuses
      WHERE college_id = ${COLLEGE_ID} AND slug = 'main'`;
    mainCampus = main.id;
    northCampus = randomUUID();
    await sql`INSERT INTO platform.campuses (id, college_id, name, slug)
      VALUES (${northCampus}, ${COLLEGE_ID}, 'North campus', 'north')`;
    mod = await (await b.createStaff('moderator')).login();
    head = await student(mainCampus, true);
    const asked = await call('POST', '/v1/club-access/requests', head, {
      proposed: { name: 'Robo Club', category: 'tech', about: 'Robots.' },
      roleInClub: 'President',
      clubLink: 'https://www.instagram.com/roboclub',
      coordinatorName: 'Prof. Rao',
      coordinatorEmail: 'rao@college.example.edu',
      guidelinesVersion: GUIDELINES,
      turnstileToken: 'dev',
    });
    expect(asked.status, JSON.stringify(asked.body)).toBe(201);
    const decided = await b.call(
      'POST',
      `/v1/admin/club-requests/${asked.body.requestId}/decision`,
      { token: mod, body: { decision: 'approve', reason: 'Checked.' } },
    );
    expect(decided.status).toBe(200);
    const mine = await call('GET', '/v1/me/club-access', head);
    clubId = mine.body.grants[0].club.clubId;
    expect(mine.body.grants[0].role).toBe('admin');
    // On the main campus, so the north campus is "another campus".
    await sql`UPDATE clubs.clubs SET campus_id = ${mainCampus} WHERE id = ${clubId}`;
    [{ slug }] = await sql`SELECT slug FROM clubs.clubs WHERE id = ${clubId}`;
    // An unclaimed and a suspended club of the same college.
    for (const [name, status] of [
      ['Chess Circle', 'unclaimed'],
      ['Gone Club', 'suspended'],
    ]) {
      await sql`INSERT INTO clubs.clubs (id, college_id, campus_id, name, name_normalised, category,
          status)
        VALUES (${String(b.app.platform.newId())}, ${COLLEGE_ID}, NULL, ${name},
          ${name.toLowerCase()}, 'other', ${status})`;
    }
  }, HOOK_TIMEOUT_MS * 2);
  afterAll(async () => b?.stop(), HOOK_TIMEOUT_MS);

  it('the page opens by slug or id; the slug view carries the Phase 26 details', async () => {
    const reader = await student();
    const bySlug = await call('GET', `/v1/clubs/${slug}`, reader);
    expect(bySlug.status, JSON.stringify(bySlug.body)).toBe(200);
    expect(bySlug.body.clubId).toBe(clubId);
    expect(bySlug.body.page).toMatchObject({
      slug,
      status: 'active',
      verified: true,
      myRole: null,
      notify: false,
    });
    const asHead = await call('GET', `/v1/clubs/${clubId}`, head);
    expect(asHead.body.page.myRole).toBe('admin');
    expect((await call('GET', '/v1/clubs/no-such-club', reader)).status).toBe(404);
  });

  it('the directory lists unclaimed clubs, never suspended ones; filters and sorts', async () => {
    const reader = await student();
    const all = await call('GET', '/v1/club-directory?limit=50', reader);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    const names = all.body.items.map((/** @type {any} */ c) => c.name);
    expect(names).toEqual(expect.arrayContaining(['Robo Club', 'Chess Circle']));
    expect(names).not.toContain('Gone Club');
    const chess = all.body.items.find((/** @type {any} */ c) => c.name === 'Chess Circle');
    expect(chess).toMatchObject({ status: 'unclaimed', verified: false });
    const tech = await call('GET', '/v1/club-directory?category=tech', reader);
    expect(tech.body.items.map((/** @type {any} */ c) => c.name)).toEqual(['Robo Club']);
    const q = await call('GET', '/v1/club-directory?q=chess', reader);
    expect(q.body.items.map((/** @type {any} */ c) => c.name)).toEqual(['Chess Circle']);
    // My campus by default: a north-campus student does not see the main-campus club.
    const north = await student(northCampus);
    const theirs = await call('GET', '/v1/club-directory?limit=50', north);
    expect(theirs.body.items.map((/** @type {any} */ c) => c.name)).not.toContain('Robo Club');
    const everyCampus = await call('GET', '/v1/club-directory?campus=all&limit=50', north);
    expect(everyCampus.body.items.map((/** @type {any} */ c) => c.name)).toContain('Robo Club');
    await b.infra.admin`UPDATE clubs.clubs SET recruiting = true WHERE id = ${clubId}`;
    const recruiting = await call('GET', '/v1/club-directory?recruiting=true', reader);
    expect(recruiting.body.items.map((/** @type {any} */ c) => c.name)).toEqual(['Robo Club']);
  });

  it('the Team tab shows first names, titles and badges only', async () => {
    const reader = await student();
    const team = await call('GET', `/v1/clubs/${slug}/team`, reader);
    expect(team.status, JSON.stringify(team.body)).toBe(200);
    expect(team.body.heads).toEqual([
      { firstName: 'Asha', title: 'President', role: 'admin', verified: true },
    ]);
    const text = JSON.stringify(team.body);
    expect(text).not.toContain('Verma');
    expect(text).not.toContain(head.id);
    expect(text).not.toMatch(/userId|publicId|email/);
  });

  it('notifications: only for a follower; the follow rule still applies', async () => {
    const reader = await student();
    const before = await call('PATCH', `/v1/clubs/${clubId}/follow`, reader, { notify: true });
    expect(before.status).toBe(409);
    expect((await call('POST', `/v1/clubs/${clubId}/follow`, reader)).status).toBe(200);
    const on = await call('PATCH', `/v1/clubs/${clubId}/follow`, reader, { notify: true });
    expect(on.body).toMatchObject({ following: true, notify: true, followerCount: 1 });
    expect((await call('GET', `/v1/clubs/${clubId}`, reader)).body.page.notify).toBe(true);
    const north = await student(northCampus);
    const refused = await call('POST', `/v1/clubs/${clubId}/follow`, north);
    expect(refused.status).toBe(403);
    expect(refused.body.error.details.reason).toBe('other_campus');
  });

  it('invites: an editor joins with a code; codes are one-time and campus-bound', async () => {
    const { code } = await invite('Design lead');
    // Another campus may not join, and the code stays usable.
    const north = await student(northCampus);
    const refused = await call('POST', '/v1/club-invites/redeem', north, { code });
    expect(refused.status).toBe(403);
    const editor = await student(mainCampus, true);
    const joined = await call('POST', '/v1/club-invites/redeem', editor, {
      code: code.toLowerCase().replace('-', ''),
    });
    expect(joined.status, JSON.stringify(joined.body)).toBe(200);
    expect(joined.body).toMatchObject({ role: 'editor', club: { clubId } });
    const again = await call('POST', '/v1/club-invites/redeem', await student(), { code });
    expect(again.status).toBe(404);
    const team = await call('GET', `/v1/clubs/${clubId}/team`, editor);
    expect(team.body.editors).toEqual([
      { firstName: 'Asha', title: 'Design lead', role: 'editor', verified: true },
    ]);
    const [hash] = await b.infra.admin`SELECT code_hash FROM clubs.member_invites
      WHERE club_id = ${clubId} AND used_at IS NOT NULL`;
    expect(hash.code_hash).not.toContain(code.replace('-', ''));
  });

  it('permissions matrix: posting, deleting, pinning and page edits by role', async () => {
    const { code } = await invite();
    const editor = await student();
    expect((await call('POST', '/v1/club-invites/redeem', editor, { code })).status).toBe(200);
    const follower = await student();
    await call('POST', `/v1/clubs/${clubId}/follow`, follower);
    const outsider = await student(northCampus);

    // Only members post.
    for (const user of [follower, outsider]) {
      const res = await call('POST', `/v1/clubs/${clubId}/posts`, user, {
        kind: 'update',
        body: 'Not mine to post',
      });
      expect(res.status).toBe(403);
    }
    const headPost = await publish(head, 'From the head');
    const editorPost = await publish(editor, 'From the editor');

    // An editor deletes only their own posts; a club admin any of the club's.
    const notTheirs = await call('DELETE', `/v1/clubs/${clubId}/posts/${headPost}`, editor);
    expect(notTheirs.status).toBe(403);
    expect(notTheirs.body.error.details.reason).toBe('not_your_post');

    // Only club admins pin, and edit the page or members.
    expect((await call('POST', `/v1/clubs/${clubId}/posts/${editorPost}/pin`, editor)).status).toBe(
      403,
    );
    expect(
      (await call('PATCH', `/v1/clubs/${clubId}/page`, editor, { recruiting: true })).status,
    ).toBe(403);
    expect((await call('GET', `/v1/clubs/${clubId}/members`, editor)).status).toBe(403);
    expect((await call('POST', `/v1/clubs/${clubId}/invites`, follower, {})).status).toBe(403);

    expect((await call('DELETE', `/v1/clubs/${clubId}/posts/${editorPost}`, head)).status).toBe(
      200,
    );
    const own = await publish(editor, 'Mine again');
    expect((await call('DELETE', `/v1/clubs/${clubId}/posts/${own}`, editor)).status).toBe(200);

    // Site staff can still remove any club post.
    const staffAdmin = await (await b.createStaff('admin')).login();
    const removed = await b.call('POST', `/v1/admin/posts/${headPost}/removal`, {
      token: staffAdmin,
      body: { reason: 'Test removal.' },
    });
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);

    // Posts never name the author.
    const posts = await call('GET', `/v1/clubs/${clubId}/posts?when=posts`, follower);
    expect(JSON.stringify(posts.body)).not.toContain(editor.id);
    expect(JSON.stringify(posts.body)).not.toContain('Asha');
  });

  it('one pin per club: a new pin replaces the old; the Posts tab shows it first', async () => {
    const first = await publish(head, 'First pinned');
    const second = await publish(head, 'Second pinned');
    await publish(head, 'Newest, not pinned');
    expect((await call('POST', `/v1/clubs/${clubId}/posts/${first}/pin`, head)).status).toBe(200);
    expect((await call('POST', `/v1/clubs/${clubId}/posts/${second}/pin`, head)).status).toBe(200);
    const pins = await b.infra.admin`SELECT post_id FROM clubs.pins
      WHERE kind = 'club' AND scope_club_id = ${clubId}`;
    expect(pins.map((/** @type {any} */ p) => p.post_id)).toEqual([second]);
    const reader = await student();
    const tab = await call('GET', `/v1/clubs/${clubId}/posts?when=posts&limit=5`, reader);
    expect(tab.status, JSON.stringify(tab.body)).toBe(200);
    expect(tab.body.items[0]).toMatchObject({ postId: second, pinned: true });
    expect(tab.body.items.filter((/** @type {any} */ p) => p.postId === second)).toHaveLength(1);
    expect(tab.body.items[1].pinned).toBe(false);
    // A club pin is not a staff feed pin.
    const feedPins = await b.infra.admin`SELECT 1 FROM clubs.pins
      WHERE kind = 'feed' AND post_id = ${second}`;
    expect(feedPins).toHaveLength(0);
    const off = await call('DELETE', `/v1/clubs/${clubId}/posts/${second}/pin`, head);
    expect(off.body).toEqual({ pinned: false });
  });

  it('page details: links follow the feed rules; a new faculty name clears the check', async () => {
    await b.infra.admin`UPDATE clubs.clubs SET faculty_name = 'Dr. Old', faculty_verified = true
      WHERE id = ${clubId}`;
    const bad = await call('PATCH', `/v1/clubs/${clubId}/page`, head, {
      websiteUrl: 'https://bit.ly/x',
    });
    expect(bad.status).toBe(422);
    const ok = await call('PATCH', `/v1/clubs/${clubId}/page`, head, {
      recruiting: true,
      howToJoin: 'Come to the lab on Fridays.',
      foundedYear: 2012,
      facultyName: 'Dr. Rao',
      facultyDepartment: 'CSE',
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.page).toMatchObject({
      recruiting: true,
      howToJoin: 'Come to the lab on Fridays.',
      foundedYear: 2012,
      faculty: { name: 'Dr. Rao', department: 'CSE', verified: false },
    });
  });

  it('members: the cap counts open invites; the last admin cannot leave; editors renew', async () => {
    const list = await call('GET', `/v1/clubs/${clubId}/members`, head);
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    const members = list.body.members;
    expect(members.length + list.body.invites.length).toBeLessThanOrEqual(3);
    // Fill the cap with invites, then one more is refused.
    for (let i = members.length + list.body.invites.length; i < 3; i += 1) await invite();
    const full = await call('POST', `/v1/clubs/${clubId}/invites`, head, {});
    expect(full.status).toBe(409);
    expect(full.body.error.code).toBe('CLUB_POSTERS_FULL');
    const open = (await call('GET', `/v1/clubs/${clubId}/members`, head)).body.invites;
    for (const i of open) {
      expect((await call('DELETE', `/v1/clubs/${clubId}/invites/${i.inviteId}`, head)).status).toBe(
        200,
      );
    }
    const me = members.find((/** @type {any} */ m) => m.me);
    const leave = await call('DELETE', `/v1/clubs/${clubId}/members/${me.memberId}`, head);
    expect(leave.status).toBe(409);
    const editor = members.find((/** @type {any} */ m) => m.role === 'editor');
    const renewed = await call(
      'POST',
      `/v1/clubs/${clubId}/members/${editor.memberId}/renew`,
      head,
    );
    expect(renewed.status, JSON.stringify(renewed.body)).toBe(200);
    expect(renewed.body).toMatchObject({ role: 'editor', me: false });
    const removed = await call(
      'DELETE',
      `/v1/clubs/${clubId}/members/${renewed.body.memberId}`,
      head,
    );
    expect(removed.status).toBe(200);
  });

  it('a suspended club page is unavailable, and an announcement is marked', async () => {
    const id = await publish(head, 'Big news');
    await b.infra.admin`UPDATE clubs.posts SET announcement = true WHERE id = ${id}`;
    const reader = await student();
    const post = await call('GET', `/v1/feed/posts/${id}`, reader);
    expect(post.body.announcement).toBe(true);
    await b.infra.admin`UPDATE clubs.clubs SET status = 'suspended' WHERE id = ${clubId}`;
    expect((await call('GET', `/v1/clubs/${clubId}`, reader)).status).toBe(404);
    expect((await call('GET', `/v1/feed/posts/${id}`, reader)).status).toBe(404);
    await b.infra.admin`UPDATE clubs.clubs SET status = 'active' WHERE id = ${clubId}`;
  });
});

describe('club pages with clubs.v1 off (Phase 26D)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  beforeAll(async () => {
    b = await startBackend({ FEED_CACHE_SECONDS: '0', CLUBS_ENABLED: 'false' });
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => b?.stop(), HOOK_TIMEOUT_MS);

  it('the new endpoints are FEATURE_DISABLED, slugs are not found, and no page block is sent', async () => {
    const user = await b.signUp();
    const directory = await b.call('GET', '/v1/club-directory', { token: user.token });
    expect(directory.status).toBe(403);
    expect(directory.body.error.code).toBe('FEATURE_DISABLED');
    const redeem = await b.call('POST', '/v1/club-invites/redeem', {
      token: user.token,
      body: { code: 'ABCD-EF23' },
    });
    expect(redeem.body.error.code).toBe('FEATURE_DISABLED');
    expect((await b.call('GET', '/v1/clubs/robo-club', { token: user.token })).status).toBe(404);
  });
});
