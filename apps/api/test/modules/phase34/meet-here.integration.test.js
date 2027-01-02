// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { COLLEGE_ID, startBackend, WAIT_MS } from '../phase10/harness.js';

/**
 * Phase 34 — Meet here (flag `meet_here.v1`). Covers: shown only with the flag, same campus and
 * at least 2 active places; ask / OK / other place / not today / cancel; only the two members can
 * see or change a plan; each changes only their own status; read-time expiry; closing with the
 * chat; staff places (admin role, audited); and no location anywhere. Places here are made up.
 */
describe('Meet here (Phase 34)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  let admin = '';
  let moderator = '';

  beforeAll(async () => {
    b = await startBackend({});
    admin = await (await b.createStaff('admin')).login();
    moderator = await (await b.createStaff('moderator')).login();
    await b.infra
      .admin`INSERT INTO platform.feature_flags (key, enabled) VALUES ('meet_here.v1', true)
      ON CONFLICT (key) DO UPDATE SET enabled = true`;
    await b.app.platform.flags.invalidate();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => b?.stop(), HOOK_TIMEOUT_MS);

  const key = () => ({ 'idempotency-key': randomUUID() });

  async function newCampus() {
    const id = String(b.app.platform.newId());
    await b.infra.admin`INSERT INTO platform.campuses (id, college_id, name, slug)
      VALUES (${id}, ${COLLEGE_ID}, ${`Campus ${id.slice(-6)}`}, ${`m-${id.slice(-12)}`})`;
    return id;
  }
  /** @param {string} campusId @param {string} name @param {Record<string, unknown>} [extra] */
  async function addPlace(campusId, name, extra = {}) {
    const res = await b.call('POST', '/v1/admin/meet-places', {
      token: admin,
      body: { campusId, name, spot: 'By the front steps', icon: 'cafe', x: 30, y: 40, ...extra },
      headers: key(),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body;
  }
  /** Two matched people on a campus (with its places). @param {string} campusId */
  async function pair(campusId) {
    const a = await b.signUp();
    const c = await b.signUp();
    const matchId = await b.match(a, c);
    for (const u of [a, c]) {
      await b.infra.admin`UPDATE identity.users SET campus_id = ${campusId} WHERE id = ${u.id}`;
    }
    return { a, c, matchId };
  }
  /** @param {any} u @param {string} id */
  const meet = (u, id) => b.call('GET', `/v1/conversations/${id}/meet`, { token: u.token });
  /** @param {any} u @param {string} id @param {string} placeId @param {number} [inMinutes] */
  const ask = (u, id, placeId, inMinutes = 10) =>
    b.call('POST', `/v1/conversations/${id}/meet`, {
      token: u.token,
      body: { placeId, inMinutes },
      headers: key(),
    });
  /** @param {any} u @param {string} id @param {string} planId @param {string} action @param {unknown} [body] */
  const act = (u, id, planId, action, body) =>
    b.call('POST', `/v1/conversations/${id}/meet/${planId}/${action}`, {
      token: u.token,
      ...(body ? { body } : {}),
      headers: key(),
    });

  it('is available only with the same campus and at least 2 active places', async () => {
    const campus = await newCampus();
    const { a, c, matchId } = await pair(campus);
    expect((await meet(a, matchId)).body).toEqual({
      available: false,
      places: [],
      mapUrl: null,
      plan: null,
    });
    const first = await addPlace(campus, 'Test Canteen');
    expect((await meet(a, matchId)).body.available).toBe(false);
    await addPlace(campus, 'Test Library', { icon: 'library' });
    const view = await meet(a, matchId);
    expect(view.body.available).toBe(true);
    expect(view.body.places.map((/** @type {any} */ p) => p.name)).toEqual([
      'Test Canteen',
      'Test Library',
    ]);
    expect(view.body.mapUrl).toBeNull();
    // Turning one off hides the button again.
    const off = await b.call('PUT', `/v1/admin/meet-places/${first.id}`, {
      token: admin,
      body: {
        campusId: campus,
        name: first.name,
        icon: first.icon,
        x: first.x,
        y: first.y,
        active: false,
      },
      headers: key(),
    });
    expect(off.status).toBe(200);
    expect((await meet(a, matchId)).body.available).toBe(false);
    // A different campus: not available.
    await b.infra
      .admin`UPDATE identity.users SET campus_id = ${await newCampus()} WHERE id = ${c.id}`;
    expect((await meet(a, matchId)).body.available).toBe(false);
  });

  it('ask, OK, statuses: each person changes only their own; "both here" shows to both', async () => {
    const campus = await newCampus();
    const place = await addPlace(campus, 'Test Canteen');
    await addPlace(campus, 'Test Gate', { icon: 'gate' });
    const { a, c, matchId } = await pair(campus);
    const asked = await ask(a, matchId, place.id, 20);
    expect(asked.status, JSON.stringify(asked.body)).toBe(200);
    expect(asked.body.state).toBe('asked');
    expect(asked.body.askedByMe).toBe(true);
    const planId = asked.body.id;
    // One open plan per chat.
    expect((await ask(a, matchId, place.id)).body.error.code).toBe('CONFLICT');
    // The asker cannot answer their own question.
    expect((await act(a, matchId, planId, 'answer', { answer: 'ok' })).body.error.code).toBe(
      'FORBIDDEN',
    );
    const ok = await act(c, matchId, planId, 'answer', { answer: 'ok' });
    expect(ok.body.state).toBe('accepted');
    const mine = await act(a, matchId, planId, 'status', { status: 'on_the_way' });
    expect(mine.body.myStatus).toBe('on_the_way');
    expect(mine.body.theirStatus).toBe('not_left');
    // A status body naming the other person is refused by the contract.
    const sneaky = await b.call('POST', `/v1/conversations/${matchId}/meet/${planId}/status`, {
      token: a.token,
      body: { status: 'here', userId: c.publicId },
      headers: key(),
    });
    expect(sneaky.status).toBe(400);
    expect((await meet(c, matchId)).body.plan.myStatus).toBe('not_left');
    await act(a, matchId, planId, 'status', { status: 'here' });
    await act(c, matchId, planId, 'status', { status: 'here' });
    const both = (await meet(a, matchId)).body.plan;
    expect([both.myStatus, both.theirStatus]).toEqual(['here', 'here']);
    // The cards are in the chat (reports and retention cover them).
    const cards = await b.infra
      .admin`SELECT kind, body FROM chat.messages WHERE conversation_id = ${matchId} AND kind = 'meet'`;
    expect(cards.length).toBe(2);
    const statuses = await b.infra
      .admin`SELECT * FROM chat.meet_statuses WHERE plan_id = ${planId}`;
    expect(statuses).toHaveLength(2);
  });

  it('"Other place" replaces the plan; "Not today" declines; cancel works for either member', async () => {
    const campus = await newCampus();
    const p1 = await addPlace(campus, 'Test Canteen');
    const p2 = await addPlace(campus, 'Test Garden', { icon: 'garden' });
    const { a, c, matchId } = await pair(campus);
    const first = await ask(a, matchId, p1.id);
    const other = await ask(c, matchId, p2.id, 0);
    expect(other.status).toBe(200);
    expect(other.body.place.name).toBe('Test Garden');
    const rows = await b.infra.admin`SELECT state FROM chat.meet_plans WHERE id = ${first.body.id}`;
    expect(rows[0].state).toBe('replaced');
    const no = await act(a, matchId, other.body.id, 'answer', { answer: 'not_today' });
    expect(no.body.state).toBe('declined');
    const again = await ask(a, matchId, p1.id);
    const cancelled = await act(c, matchId, again.body.id, 'cancel');
    expect(cancelled.body.state).toBe('cancelled');
  });

  it('only the two members can see or change a plan', async () => {
    const campus = await newCampus();
    const place = await addPlace(campus, 'Test Canteen');
    await addPlace(campus, 'Test Courts', { icon: 'sports' });
    const { a, c, matchId } = await pair(campus);
    const outsider = await b.signUp();
    await b.infra.admin`UPDATE identity.users SET campus_id = ${campus} WHERE id = ${outsider.id}`;
    const plan = (await ask(a, matchId, place.id)).body;
    expect((await meet(outsider, matchId)).body.error.code).toBe('NOT_A_MEMBER');
    for (const res of [
      await act(outsider, matchId, plan.id, 'answer', { answer: 'ok' }),
      await act(outsider, matchId, plan.id, 'status', { status: 'here' }),
      await act(outsider, matchId, plan.id, 'cancel'),
    ]) {
      expect(res.body.error.code).toBe('NOT_A_MEMBER');
    }
    // A plan id from another chat is NOT_FOUND here.
    const other = await pair(campus);
    const foreign = (await ask(other.a, other.matchId, place.id)).body;
    expect((await act(c, matchId, foreign.id, 'answer', { answer: 'ok' })).body.error.code).toBe(
      'NOT_FOUND',
    );
  });

  it('a plan expires 2 hours after its time without any job', async () => {
    const campus = await newCampus();
    const place = await addPlace(campus, 'Test Canteen');
    await addPlace(campus, 'Test Block', { icon: 'building' });
    const { a, c, matchId } = await pair(campus);
    const plan = (await ask(a, matchId, place.id)).body;
    await act(c, matchId, plan.id, 'answer', { answer: 'ok' });
    await b.infra
      .admin`UPDATE chat.meet_plans SET meet_at = now() - interval '3 hours' WHERE id = ${plan.id}`;
    expect((await meet(a, matchId)).body.plan.state).toBe('expired');
    expect((await act(a, matchId, plan.id, 'status', { status: 'here' })).body.error.code).toBe(
      'CONFLICT',
    );
    // A new plan can be made once the old one has lapsed.
    expect((await ask(a, matchId, place.id)).status).toBe(200);
  });

  it('a block closes the open plan at once', async () => {
    const campus = await newCampus();
    const place = await addPlace(campus, 'Test Canteen');
    await addPlace(campus, 'Test Lawn', { icon: 'garden' });
    const { a, c, matchId } = await pair(campus);
    const plan = (await ask(a, matchId, place.id)).body;
    await b.call('POST', '/v1/blocks', { token: c.token, body: { targetId: a.publicId } });
    await eventually(async () => {
      const [row] = await b.infra.admin`SELECT state FROM chat.meet_plans WHERE id = ${plan.id}`;
      return row.state === 'closed' ? true : null;
    }, WAIT_MS);
  });

  it('places: admin only, audited; moderators cannot edit', async () => {
    const campus = await newCampus();
    const denied = await b.call('POST', '/v1/admin/meet-places', {
      token: moderator,
      body: { campusId: campus, name: 'Nope', x: 1, y: 1 },
      headers: key(),
    });
    expect(denied.status).toBe(403);
    const made = await addPlace(campus, 'Test Canteen');
    const list = await b.call('GET', `/v1/admin/meet-places?campusId=${campus}`, { token: admin });
    expect(list.body.items.map((/** @type {any} */ p) => p.id)).toEqual([made.id]);
    const audit = await eventually(async () => {
      const rows = await b.infra
        .admin`SELECT action FROM admin.audit_log WHERE target_id = ${made.id}`;
      return rows.length > 0 ? rows : null;
    }, WAIT_MS);
    expect(audit.map((/** @type {any} */ r) => r.action)).toContain('meet.place_created');
  });

  it('no location field in any request or response', async () => {
    const campus = await newCampus();
    const place = await addPlace(campus, 'Test Canteen');
    await addPlace(campus, 'Test Hall', { icon: 'building' });
    const { a, matchId } = await pair(campus);
    await ask(a, matchId, place.id);
    const text = JSON.stringify((await meet(a, matchId)).body);
    expect(text).not.toMatch(/"(lat|lng|latitude|longitude|distance|location|coords|accuracyM)"/);
  });
});
