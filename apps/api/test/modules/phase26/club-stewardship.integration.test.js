// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { jpegWithGps } from '../media/images.js';
import { COLLEGE_ID, startBackend, WAIT_MS } from '../phase10/harness.js';
import { EVENTS_ENV, eventsHelpers } from '../events/helpers.js';

const GUIDELINES = '2026-12-draft';

/**
 * Phase 26, stage E: claims of unclaimed pages, handovers, the club's events, the staff club
 * tools (create, campus, faculty check) and new-post notifications, with `clubs.v1` on.
 */
describe('club claims, handovers, events and staff tools (Phase 26E)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof eventsHelpers>} */
  let ev;
  /** @type {string} */
  let mod;
  /** @type {string} */
  let admin;
  /** @type {string} */
  let mainCampus;
  /** @type {string} */
  let northCampus;

  /** @param {string} method @param {string} path @param {any} user @param {any} [body] */
  const call = (method, path, user, body) =>
    b.call(method, path, { token: user.token, ...(body ? { body } : {}) });
  /** @param {string} method @param {string} path @param {string} token @param {any} [body] */
  const staff = (method, path, token, body) =>
    b.call(method, path, { token, ...(body ? { body } : {}) });

  /** A verified student with a named profile, on a campus. @param {string} [campus] */
  async function student(campus = mainCampus) {
    const user = await b.signUp();
    await b.completeProfile(user, { name: 'Asha Verma' });
    await b.activateProfile(user);
    await b.infra.admin`UPDATE identity.users SET campus_id = ${campus} WHERE id = ${user.id}`;
    return user;
  }

  /** A confirmed proof photo. @param {any} user */
  async function proof(user) {
    const bytes = await jpegWithGps({ width: 500, height: 400 });
    const created = await call('POST', '/v1/club-access/uploads', user, {
      purpose: 'club_proof',
      file: { contentType: 'image/jpeg', sizeBytes: bytes.length },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const put = await fetch(created.body.url, {
      method: 'PUT',
      headers: created.body.headers,
      body: bytes,
    });
    expect(put.status).toBe(200);
    await call('POST', `/v1/media/uploads/${created.body.uploadId}/confirm`, user, {});
    return /** @type {string} */ (created.body.uploadId);
  }

  /** @param {any} user @param {string} clubId @param {Record<string, unknown>} [extra] */
  const claim = (user, clubId, extra = {}) =>
    call('POST', '/v1/club-access/requests', user, {
      clubId,
      roleInClub: 'President',
      coordinatorName: 'Prof. Rao',
      coordinatorEmail: 'rao@college.example.edu',
      guidelinesVersion: GUIDELINES,
      turnstileToken: 'dev',
      ...extra,
    });

  /** An unclaimed club page made by staff. @param {string} name @param {string} [campusId] */
  async function unclaimed(name, campusId = mainCampus) {
    const clubId = String(b.app.platform.newId());
    const made = await staff('POST', '/v1/admin/clubs', admin, {
      clubId,
      name,
      category: 'tech',
      about: 'Made by staff.',
      campusId,
    });
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    return clubId;
  }

  /** A club claimed and approved for `head`; returns its id. @param {any} head @param {string} name */
  async function runningClub(head, name) {
    const clubId = await unclaimed(name);
    const asked = await claim(head, clubId, { proofUploadId: await proof(head) });
    expect(asked.status, JSON.stringify(asked.body)).toBe(201);
    const ok = await staff(
      'POST',
      `/v1/admin/club-requests/${asked.body.requestId}/decision`,
      mod,
      {
        decision: 'approve',
        reason: 'Checked.',
      },
    );
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    return clubId;
  }

  /** An editor of the club, joined with an invite code. @param {any} head @param {string} clubId */
  async function editorOf(head, clubId) {
    const made = await call('POST', `/v1/clubs/${clubId}/invites`, head, { title: 'Design lead' });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const editor = await student();
    const joined = await call('POST', '/v1/club-invites/redeem', editor, { code: made.body.code });
    expect(joined.status, JSON.stringify(joined.body)).toBe(200);
    return { editor, memberId: /** @type {string} */ (joined.body.grantId) };
  }

  beforeAll(async () => {
    b = await startBackend({
      ...EVENTS_ENV,
      FEED_CACHE_SECONDS: '0',
      CLUB_POSTS_PER_DAY: '50',
      CLUB_REQUESTS_PER_DAY: '20',
      CLUB_MAX_POSTERS: '3',
      CLUBS_ENABLED: 'true',
    });
    ev = eventsHelpers(b);
    const sql = b.infra.admin;
    const [main] = await sql`SELECT id FROM platform.campuses
      WHERE college_id = ${COLLEGE_ID} AND slug = 'main'`;
    mainCampus = main.id;
    northCampus = randomUUID();
    await sql`INSERT INTO platform.campuses (id, college_id, name, slug)
      VALUES (${northCampus}, ${COLLEGE_ID}, 'North campus', 'north')`;
    mod = await (await b.createStaff('moderator')).login();
    admin = await (await b.createStaff('admin')).login();
  }, HOOK_TIMEOUT_MS * 2);
  afterAll(async () => b?.stop(), HOOK_TIMEOUT_MS);

  describe('staff club tools', () => {
    it('creates an unclaimed club (idempotent by id); moderators may not', async () => {
      const clubId = String(b.app.platform.newId());
      const body = { clubId, name: 'Astro Club', category: 'tech', campusId: mainCampus };
      const made = await staff('POST', '/v1/admin/clubs', admin, body);
      expect(made.status, JSON.stringify(made.body)).toBe(200);
      expect(made.body).toMatchObject({
        clubId,
        status: 'unclaimed',
        campusName: 'Main campus',
        slug: 'astro-club',
        activePosters: 0,
      });
      expect((await staff('POST', '/v1/admin/clubs', admin, body)).status).toBe(200);
      const twin = await staff('POST', '/v1/admin/clubs', admin, {
        ...body,
        clubId: String(b.app.platform.newId()),
      });
      expect(twin.status).toBe(409);
      expect((await staff('POST', '/v1/admin/clubs', mod, body)).status).toBe(403);
      const audit = await b.infra.admin`SELECT 1 FROM admin.audit_log
        WHERE action = 'club.created' AND target_id = ${clubId}`;
      expect(audit).toHaveLength(1);
      // Unclaimed pages show in the directory, as unclaimed.
      const dir = await call('GET', '/v1/club-directory?q=astro', await student());
      expect(dir.body.items[0]).toMatchObject({ clubId, status: 'unclaimed', verified: false });
    });

    it('assigns a campus to a club without one, listed in "Clubs without a campus"', async () => {
      const clubId = String(b.app.platform.newId());
      await b.infra.admin`INSERT INTO clubs.clubs (id, college_id, campus_id, name, name_normalised,
          category, status)
        VALUES (${clubId}, ${COLLEGE_ID}, NULL, 'Old Drama Club', 'old drama club', 'cultural', 'active')`;
      const list = await staff(
        'GET',
        '/v1/admin/clubs?status=active&noCampus=true&limit=50',
        admin,
      );
      expect(list.status, JSON.stringify(list.body)).toBe(200);
      expect(list.body.items.map((/** @type {any} */ c) => c.clubId)).toContain(clubId);
      expect(list.body.items.every((/** @type {any} */ c) => c.campusName === null)).toBe(true);
      const forCollege = await staff(
        'GET',
        `/v1/admin/clubs?status=active&noCampus=true&collegeId=${COLLEGE_ID}`,
        admin,
      );
      expect(forCollege.body.items.map((/** @type {any} */ c) => c.clubId)).toContain(clubId);
      const campuses = await staff('GET', '/v1/admin/club-campuses', admin);
      expect(campuses.body.items.map((/** @type {any} */ c) => c.id)).toContain(northCampus);
      // A campus of another college is refused.
      const [{ id: elsewhere }] = await b.infra.admin`SELECT id FROM platform.campuses
        WHERE college_id <> ${COLLEGE_ID} LIMIT 1`.then((rows) =>
        rows.length > 0 ? rows : [{ id: randomUUID() }],
      );
      const wrong = await staff('POST', `/v1/admin/clubs/${clubId}/campus`, admin, {
        campusId: elsewhere,
        note: 'Wrong one.',
      });
      expect(wrong.status).toBe(409);
      const set = await staff('POST', `/v1/admin/clubs/${clubId}/campus`, admin, {
        campusId: northCampus,
        note: 'North campus club.',
      });
      expect(set.status, JSON.stringify(set.body)).toBe(200);
      expect(set.body.campusName).toBe('North campus');
      const after = await staff(
        'GET',
        '/v1/admin/clubs?status=active&noCampus=true&limit=50',
        admin,
      );
      expect(after.body.items.map((/** @type {any} */ c) => c.clubId)).not.toContain(clubId);
    });

    it('checks the faculty coordinator only when the page names one', async () => {
      const clubId = await unclaimed('Faculty Check Club');
      const none = await staff('POST', `/v1/admin/clubs/${clubId}/faculty`, admin, {
        verified: true,
        note: 'Called.',
      });
      expect(none.status).toBe(409);
      await b.infra.admin`UPDATE clubs.clubs SET faculty_name = 'Dr. Rao', faculty_dept = 'CSE'
        WHERE id = ${clubId}`;
      const ok = await staff('POST', `/v1/admin/clubs/${clubId}/faculty`, admin, {
        verified: true,
        note: 'Called the department.',
      });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(ok.body.faculty).toEqual({ name: 'Dr. Rao', department: 'CSE', verified: true });
      const team = await call('GET', `/v1/clubs/${clubId}/team`, await student());
      expect(team.body.faculty).toMatchObject({ verified: true });
    });
  });

  describe('claims', () => {
    it('a claim needs a proof photo and the club’s campus; no link needed', async () => {
      const clubId = await unclaimed('Claim Rules Club');
      const north = await student(northCampus);
      const other = await claim(north, clubId, { proofUploadId: await proof(north) });
      expect(other.status).toBe(403);
      expect(other.body.error.details.reason).toBe('other_campus');
      const me = await student();
      const bare = await claim(me, clubId);
      expect(bare.status).toBe(400);
      const asked = await claim(me, clubId, {
        proofUploadId: await proof(me),
        note: 'I am the president this year.',
      });
      expect(asked.status, JSON.stringify(asked.body)).toBe(201);
      expect(asked.body).toMatchObject({ kind: 'claim', status: 'pending' });
      // One open request per person.
      const again = await claim(me, clubId, { proofUploadId: await proof(me) });
      expect(again.status).toBe(409);
      const queue = await staff('GET', '/v1/admin/club-requests', mod);
      const row = queue.body.items.find(
        (/** @type {any} */ r) => r.requestId === asked.body.requestId,
      );
      expect(row).toMatchObject({
        kind: 'claim',
        clubLink: { url: 'https://vouch.invalid/claim' },
        note: 'I am the president this year.',
        hasProof: true,
      });
    });

    it('approving a claim activates the club, makes the claimant its admin and closes rival claims', async () => {
      const clubId = await unclaimed('Rival Claims Club');
      const first = await student();
      const second = await student();
      await b.registerPush(second.token, 'ExponentPushToken[claim-rival]');
      await b.optInPush(second.token, { pushUpdates: true });
      const a = await claim(first, clubId, { proofUploadId: await proof(first) });
      const c = await claim(second, clubId, { proofUploadId: await proof(second) });
      expect([a.status, c.status]).toEqual([201, 201]);
      const ok = await staff('POST', `/v1/admin/club-requests/${a.body.requestId}/decision`, mod, {
        decision: 'approve',
        reason: 'Faculty confirmed.',
      });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      const page = await call('GET', `/v1/clubs/${clubId}`, first);
      expect(page.body.page).toMatchObject({ status: 'active', verified: true, myRole: 'admin' });
      const mine = await call('GET', '/v1/me/club-access', second);
      expect(mine.body.requests[0]).toMatchObject({ status: 'rejected' });
      await eventually(
        () =>
          b.pushes.find(
            (p) =>
              p.token === 'ExponentPushToken[claim-rival]' && p.data.type === 'club.access_decided',
          ) ?? null,
        WAIT_MS,
      );
      const late = await staff(
        'POST',
        `/v1/admin/club-requests/${c.body.requestId}/decision`,
        mod,
        {
          decision: 'approve',
          reason: 'Too late.',
        },
      );
      expect(late.status).toBe(409);
      // An active club is no longer claimable: a request for it needs the club link again.
      const third = await student();
      const asked = await claim(third, clubId, { proofUploadId: await proof(third) });
      expect(asked.status).toBe(400);
    });
  });

  describe('handover', () => {
    it('nominate an editor, cancel, nominate again; staff approve; roles move', async () => {
      const head = await student();
      await b.registerPush(head.token, 'ExponentPushToken[handover-from]');
      await b.optInPush(head.token, { pushUpdates: true });
      const clubId = await runningClub(head, 'Handover Club');
      const { editor, memberId } = await editorOf(head, clubId);
      await b.registerPush(editor.token, 'ExponentPushToken[handover-to]');
      await b.optInPush(editor.token, { pushUpdates: true });
      // Only an admin nominates, and only an editor of this club.
      const byEditor = await call('POST', `/v1/clubs/${clubId}/handover`, editor, {
        memberId,
        outgoing: 'leave',
      });
      expect(byEditor.status).toBe(403);
      const members = await call('GET', `/v1/clubs/${clubId}/members`, head);
      const myGrant = members.body.members.find((/** @type {any} */ m) => m.me).memberId;
      const self = await call('POST', `/v1/clubs/${clubId}/handover`, head, {
        memberId: myGrant,
        outgoing: 'leave',
      });
      expect(self.status).toBe(409);
      const first = await call('POST', `/v1/clubs/${clubId}/handover`, head, {
        memberId,
        outgoing: 'editor',
      });
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      expect(first.body).toMatchObject({
        successor: { memberId, firstName: 'Asha' },
        outgoing: 'editor',
        status: 'pending',
      });
      const twice = await call('POST', `/v1/clubs/${clubId}/handover`, head, {
        memberId,
        outgoing: 'leave',
      });
      expect(twice.status).toBe(409);
      const listed = await call('GET', `/v1/clubs/${clubId}/members`, head);
      expect(listed.body.handover).toMatchObject({ handoverId: first.body.handoverId });
      expect((await call('DELETE', `/v1/clubs/${clubId}/handover`, head)).status).toBe(200);
      expect((await call('DELETE', `/v1/clubs/${clubId}/handover`, head)).status).toBe(404);
      const second = await call('POST', `/v1/clubs/${clubId}/handover`, head, {
        memberId,
        outgoing: 'leave',
      });
      expect(second.status).toBe(201);
      // Staff see it with account ids; the club side never does.
      const queue = await staff('GET', '/v1/admin/club-handovers', mod);
      const row = queue.body.items.find(
        (/** @type {any} */ h) => h.handoverId === second.body.handoverId,
      );
      expect(row).toMatchObject({ club: { clubId }, outgoing: 'leave', status: 'pending' });
      expect(JSON.stringify(listed.body)).not.toMatch(/userId|publicId/);
      const ok = await staff(
        'POST',
        `/v1/admin/club-handovers/${second.body.handoverId}/decision`,
        mod,
        { decision: 'approve', reason: 'Both confirmed.' },
      );
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(ok.body).toMatchObject({ status: 'approved', decisionReason: 'Both confirmed.' });
      // The editor is now the admin; the old admin left.
      const page = await call('GET', `/v1/clubs/${clubId}`, editor);
      expect(page.body.page.myRole).toBe('admin');
      expect((await call('GET', `/v1/clubs/${clubId}`, head)).body.page.myRole).toBeNull();
      expect((await call('GET', `/v1/clubs/${clubId}/members`, head)).status).toBe(403);
      for (const token of ['ExponentPushToken[handover-from]', 'ExponentPushToken[handover-to]']) {
        await eventually(
          () =>
            b.pushes.find((p) => p.token === token && p.data.type === 'club.handover_decided') ??
            null,
          WAIT_MS,
        );
      }
      const again = await staff(
        'POST',
        `/v1/admin/club-handovers/${second.body.handoverId}/decision`,
        mod,
        { decision: 'reject', reason: 'x' },
      );
      expect(again.status).toBe(409);
      const audit = await b.infra.admin`SELECT 1 FROM admin.audit_log
        WHERE action = 'club.handover_approved' AND target_id = ${clubId}`;
      expect(audit).toHaveLength(1);
    });

    it('the outgoing admin can stay as an editor; a rejection changes nothing', async () => {
      const head = await student();
      const clubId = await runningClub(head, 'Stay Club');
      const { editor, memberId } = await editorOf(head, clubId);
      const asked = await call('POST', `/v1/clubs/${clubId}/handover`, head, {
        memberId,
        outgoing: 'editor',
      });
      const no = await staff(
        'POST',
        `/v1/admin/club-handovers/${asked.body.handoverId}/decision`,
        mod,
        {
          decision: 'reject',
          reason: 'Ask the faculty lead first.',
        },
      );
      expect(no.status).toBe(200);
      expect((await call('GET', `/v1/clubs/${clubId}`, editor)).body.page.myRole).toBe('editor');
      const retry = await call('POST', `/v1/clubs/${clubId}/handover`, head, {
        memberId,
        outgoing: 'editor',
      });
      expect(retry.status).toBe(201);
      const yes = await staff(
        'POST',
        `/v1/admin/club-handovers/${retry.body.handoverId}/decision`,
        mod,
        {
          decision: 'approve',
          reason: 'Confirmed.',
        },
      );
      expect(yes.status).toBe(200);
      expect((await call('GET', `/v1/clubs/${clubId}`, editor)).body.page.myRole).toBe('admin');
      expect((await call('GET', `/v1/clubs/${clubId}`, head)).body.page.myRole).toBe('editor');
    });

    it('removing the successor cancels the handover; staff cannot approve it then', async () => {
      const head = await student();
      const clubId = await runningClub(head, 'Cancelled Club');
      const { memberId } = await editorOf(head, clubId);
      const asked = await call('POST', `/v1/clubs/${clubId}/handover`, head, {
        memberId,
        outgoing: 'leave',
      });
      expect(asked.status).toBe(201);
      expect((await call('DELETE', `/v1/clubs/${clubId}/members/${memberId}`, head)).status).toBe(
        200,
      );
      const [row] = await b.infra.admin`SELECT status FROM clubs.handovers
        WHERE id = ${asked.body.handoverId}`;
      expect(row.status).toBe('cancelled');
      const late = await staff(
        'POST',
        `/v1/admin/club-handovers/${asked.body.handoverId}/decision`,
        mod,
        {
          decision: 'approve',
          reason: 'x',
        },
      );
      expect(late.status).toBe(409);
    });
  });

  describe('new-post notifications', () => {
    it('followers with the bell on are told once; others and the author are not', async () => {
      const head = await student();
      const clubId = await runningClub(head, 'Bell Club');
      await b.registerPush(head.token, 'ExponentPushToken[bell-author]');
      const bell = await student();
      const quiet = await student();
      await b.registerPush(bell.token, 'ExponentPushToken[bell-on]');
      await b.registerPush(quiet.token, 'ExponentPushToken[bell-off]');
      for (const u of [bell, quiet]) {
        expect((await call('POST', `/v1/clubs/${clubId}/follow`, u)).status).toBe(200);
      }
      expect(
        (await call('PATCH', `/v1/clubs/${clubId}/follow`, bell, { notify: true })).status,
      ).toBe(200);
      // The head follows their own club with the bell on, too.
      await call('POST', `/v1/clubs/${clubId}/follow`, head);
      await call('PATCH', `/v1/clubs/${clubId}/follow`, head, { notify: true });
      const created = await call('POST', `/v1/clubs/${clubId}/posts`, head, {
        kind: 'update',
        body: 'Robotics night on Friday!',
      });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      if (created.body.status !== 'published') {
        const ok = await staff('POST', `/v1/admin/posts/${created.body.postId}/decision`, mod, {
          decision: 'approve',
          reason: 'Fine.',
        });
        expect(ok.status).toBe(200);
      }
      const push = await eventually(
        () =>
          b.pushes.find(
            (p) => p.token === 'ExponentPushToken[bell-on]' && p.data.type === 'club.new_post',
          ) ?? null,
        WAIT_MS,
      );
      expect(push.data.postId).toBe(created.body.postId);
      expect(JSON.stringify(push)).not.toContain('Asha');
      const others = b.pushes.filter(
        (p) =>
          ['ExponentPushToken[bell-off]', 'ExponentPushToken[bell-author]'].includes(p.token) &&
          p.data.type === 'club.new_post',
      );
      expect(others).toEqual([]);
      // A follow kept from before clubs.v1 at another campus cannot turn the bell on.
      const north = await student(northCampus);
      await b.infra
        .admin`INSERT INTO clubs.follows (club_id, user_id) VALUES (${clubId}, ${north.id})`;
      const refused = await call('PATCH', `/v1/clubs/${clubId}/follow`, north, { notify: true });
      expect(refused.status).toBe(403);
      expect(refused.body.error.details.reason).toBe('other_campus');
      // An edit of a published post does not notify again.
      const edited = await call('PATCH', `/v1/clubs/${clubId}/posts/${created.body.postId}`, head, {
        body: 'Robotics night on Saturday!',
      });
      expect(edited.status, JSON.stringify(edited.body)).toBe(200);
      const [{ n }] = await b.infra.admin`SELECT count(*)::int AS n FROM notifications.deliveries
        WHERE template = 'club.new_post' AND user_id = ${bell.id}`;
      expect(n).toBe(1);
    });
  });

  describe('club events', () => {
    it('members who are approved hosts create events the club hosts; the club page lists them', async () => {
      const head = await student();
      const clubId = await runningClub(head, 'Events Club');
      const outsider = await student();
      const notHost = await call('POST', `/v1/clubs/${clubId}/events`, head, {
        eventId: String(b.app.platform.newId()),
        event: await ev.input(),
      });
      expect(notHost.status).toBe(403);
      expect(notHost.body.error.code).toBe('EVENT_HOST_REQUIRED');
      // Make the head an approved student host (Phase 23 rules).
      await ev.sql`UPDATE identity.users SET phone_verified_at = now() WHERE id = ${head.id}`;
      await ev.sql`INSERT INTO safety.face_checks (id, user_id, session_id, status, completed_at)
        VALUES (${randomUUID()}, ${head.id}, ${randomUUID()}, 'passed', now())`;
      const applied = await ev.apply(head);
      expect(applied.status, JSON.stringify(applied.body)).toBe(200);
      await ev.decideApplication(applied.body.applicationId, { decision: 'approve' });
      const eventId = String(b.app.platform.newId());
      const made = await call('POST', `/v1/clubs/${clubId}/events`, head, {
        eventId,
        event: await ev.input({ title: 'Robot workshop' }),
      });
      expect(made.status, JSON.stringify(made.body)).toBe(200);
      expect(made.body).toMatchObject({ eventId, clubId, host: null });
      if (made.body.status !== 'live') {
        const ok = await b.call('POST', `/v1/admin/events/${eventId}/decision`, {
          token: await ev.staffToken(),
          headers: { 'idempotency-key': randomUUID() },
          body: { decision: 'approve' },
        });
        expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      }
      const byOutsider = await call('POST', `/v1/clubs/${clubId}/events`, outsider, {
        eventId: String(b.app.platform.newId()),
        event: await ev.input(),
      });
      expect(byOutsider.status).toBe(403);
      const reader = await ev.person({ name: 'Ravi' });
      await b.activateProfile(reader);
      await b.infra
        .admin`UPDATE identity.users SET campus_id = ${mainCampus} WHERE id = ${reader.id}`;
      const upcoming = await call('GET', `/v1/clubs/${clubId}/events`, reader);
      expect(upcoming.status, JSON.stringify(upcoming.body)).toBe(200);
      expect(upcoming.body.items.map((/** @type {any} */ e) => e.eventId)).toEqual([eventId]);
      expect(upcoming.body.items[0].clubId).toBe(clubId);
      // v1 always names a host, so a club event is only read and edited through v2.
      const v1 = await call('GET', `/v1/events/${eventId}`, reader);
      expect(v1.status).toBe(404);
      const detail = await call('GET', `/v1/events/${eventId}/v2`, reader);
      expect(detail.status, JSON.stringify(detail.body)).toBe(200);
      expect(detail.body.host).toBeNull();
      expect(JSON.stringify(detail.body)).not.toContain(head.id);
      const edit = await ev.input({ title: 'Robot workshop' });
      const v1Edit = await call('PATCH', `/v1/events/${eventId}`, head, { event: edit });
      expect(v1Edit.status).toBe(404);
      const v2Edit = await call('PATCH', `/v1/events/${eventId}/v2`, head, { event: edit });
      expect(v2Edit.status, JSON.stringify(v2Edit.body)).toBe(200);
      expect(v2Edit.body).toMatchObject({ eventId, clubId, host: null });
      if (v2Edit.body.status !== 'live') {
        const again = await b.call('POST', `/v1/admin/events/${eventId}/decision`, {
          token: await ev.staffToken(),
          headers: { 'idempotency-key': randomUUID() },
          body: { decision: 'approve' },
        });
        expect(again.status, JSON.stringify(again.body)).toBe(200);
      }
      await ev.startIn(eventId, -5);
      await b.infra.admin`UPDATE events.events SET starts_at = now() - interval '5 hours',
        ends_at = now() - interval '3 hours' WHERE id = ${eventId}`;
      const past = await call('GET', `/v1/clubs/${clubId}/events?when=past`, reader);
      expect(past.body.items.map((/** @type {any} */ e) => e.eventId)).toEqual([eventId]);
      const now = await call('GET', `/v1/clubs/${clubId}/events`, reader);
      expect(now.body.items).toEqual([]);
    });
  });
});
