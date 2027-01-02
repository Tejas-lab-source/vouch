// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { COLLEGE_ID, startBackend, WAIT_MS } from '../phase10/harness.js';

/**
 * Phase 34 — Free now (flag `free_now.v1`). Covers the owner's test list: flags off, not free,
 * the crowd rule, Women only / Matches / blocks / bans / preferences both ways (list and waves),
 * waving at someone not shown, "not now", simultaneous waves, expiry without a job, and no
 * location anywhere.
 */

/** Words and keys that would mean a location or a crowd count leaked. */
const LOCATION =
  /"(lat|lng|latitude|longitude|distance|distanceM|position|location|coords|accuracyM|band|count|total)"/i;

describe('Free now (Phase 34)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  let admin = '';

  beforeAll(async () => {
    b = await startBackend({});
    admin = await (await b.createStaff('admin')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => b?.stop(), HOOK_TIMEOUT_MS);

  /** @param {string} key @param {boolean} on */
  const setFlag = async (key, on) => {
    await b.infra.admin`INSERT INTO platform.feature_flags (key, enabled)
      VALUES (${key}, ${on}) ON CONFLICT (key) DO UPDATE SET enabled = ${on}`;
    await b.app.platform.flags.invalidate();
  };

  /** A fresh campus of the test college, so each test has its own Free now list. */
  async function newCampus() {
    const id = String(b.app.platform.newId());
    await b.infra.admin`INSERT INTO platform.campuses (id, college_id, name, slug)
      VALUES (${id}, ${COLLEGE_ID}, ${`Campus ${id.slice(-6)}`}, ${`c-${id.slice(-12)}`})`;
    return id;
  }

  /**
   * A user with a complete profile on a campus.
   * @param {string} campusId @param {{ gender?: number, interestedIn?: number[], name?: string }} [d]
   */
  async function person(campusId, d = {}) {
    const user = await b.signUp();
    await b.completeProfile(user, {
      gender: d.gender ?? 0,
      interestedIn: d.interestedIn ?? [0, 1, 2],
      name: d.name,
    });
    await b.infra.admin`UPDATE identity.users SET campus_id = ${campusId} WHERE id = ${user.id}`;
    return user;
  }

  /** @param {{ token: string }} u @param {string} [activity] @param {string} [audience] */
  const free = (u, activity = 'chai', audience = 'everyone') =>
    b.call('PUT', '/v1/free-now/session', { token: u.token, body: { activity, audience } });
  /** @param {{ token: string }} u */
  const view = (u) => b.call('GET', '/v1/free-now', { token: u.token });
  /** @param {{ token: string }} u @param {{ publicId: string }} t */
  const wave = (u, t) =>
    b.call('POST', '/v1/free-now/waves', {
      token: u.token,
      body: { targetId: t.publicId },
      headers: { 'idempotency-key': randomUUID() },
    });
  /** The public ids a user sees in the list. @param {{ token: string }} u */
  const listed = async (u) => {
    const res = await view(u);
    expect(res.status).toBe(200);
    return /** @type {string[]} */ (res.body.people.map((/** @type {any} */ p) => p.card.userId));
  };
  /** @param {{ id: string }} from @param {{ id: string }} to */
  const wavesBetween = (from, to) =>
    b.infra
      .admin`SELECT * FROM matching.free_waves WHERE sender_id = ${from.id} AND target_id = ${to.id}`;

  it('flags off: every new route answers FEATURE_DISABLED and /v1/config shows both off', async () => {
    await setFlag('free_now.v1', false);
    await setFlag('meet_here.v1', false);
    const campus = await newCampus();
    const [u, t] = [await person(campus), await person(campus)];
    const matchId = await b.match(u, t);
    const calls = [
      await view(u),
      await free(u),
      await b.call('DELETE', '/v1/free-now/session', { token: u.token }),
      await wave(u, t),
      await b.call('POST', `/v1/free-now/waves/${b.app.platform.newId()}/back`, {
        token: u.token,
        headers: { 'idempotency-key': randomUUID() },
      }),
      await b.call('POST', `/v1/free-now/waves/${b.app.platform.newId()}/dismiss`, {
        token: u.token,
        headers: { 'idempotency-key': randomUUID() },
      }),
      await b.call('GET', `/v1/free-now/intro/${matchId}`, { token: u.token }),
      await b.call('GET', `/v1/conversations/${matchId}/meet`, { token: u.token }),
      await b.call('POST', `/v1/conversations/${matchId}/meet`, {
        token: u.token,
        body: { placeId: b.app.platform.newId(), inMinutes: 0 },
        headers: { 'idempotency-key': randomUUID() },
      }),
    ];
    for (const res of calls)
      expect(res.body?.error?.code, JSON.stringify(res.body)).toBe('FEATURE_DISABLED');
    expect(
      await b.infra.admin`SELECT 1 FROM matching.free_sessions WHERE user_id = ${u.id}`,
    ).toHaveLength(0);
    const config = await b.call('GET', '/v1/config', { token: u.token });
    expect(config.body.flags['free_now.v1']).toBe(false);
    expect(config.body.flags['meet_here.v1']).toBe(false);
  });

  describe('with free_now.v1 on', () => {
    beforeAll(async () => setFlag('free_now.v1', true));

    it('someone not free sees no one; starting lasts one hour; "I\'m done" ends it at once', async () => {
      const campus = await newCampus();
      const [me, a, c, d] = [
        await person(campus),
        await person(campus),
        await person(campus),
        await person(campus),
      ];
      for (const u of [a, c, d]) expect((await free(u)).status).toBe(200);
      const notFree = await view(me);
      expect(notFree.body).toEqual({ state: 'not_free', me: null, people: [], waves: [] });
      const started = await free(me, 'walk');
      expect(started.status).toBe(200);
      const ends = new Date(started.body.endsAt).getTime();
      expect(Math.abs(ends - Date.now() - 3_600_000)).toBeLessThan(60_000);
      expect((await listed(me)).sort()).toEqual([a, c, d].map((u) => u.publicId).sort());
      // One session per person: starting again keeps the running hour.
      const again = await free(me, 'food');
      expect(again.body.activity).toBe('walk');
      expect((await b.call('DELETE', '/v1/free-now/session', { token: me.token })).status).toBe(
        200,
      );
      expect((await view(me)).body.state).toBe('not_free');
      expect(await listed(a)).not.toContain(me.publicId);
    });

    it('fewer than 3: quiet, with no names, ids or count in the response', async () => {
      const campus = await newCampus();
      const [me, a, c] = [
        await person(campus),
        await person(campus, { name: 'Zenobia' }),
        await person(campus, { name: 'Quilla' }),
      ];
      for (const u of [me, a, c]) await free(u);
      const res = await view(me);
      expect(res.body.state).toBe('quiet');
      expect(res.body.people).toEqual([]);
      const text = JSON.stringify(res.body);
      for (const leak of [a.publicId, c.publicId, 'Zenobia', 'Quilla'])
        expect(text).not.toContain(leak);
      expect(text).not.toMatch(LOCATION);
      expect(Object.keys(res.body).sort()).toEqual(['me', 'people', 'state', 'waves']);
      // Nobody was "shown", so a wave does nothing.
      expect((await wave(me, a)).body).toEqual({ ok: true });
      expect(await wavesBetween(me, a)).toHaveLength(0);
    });

    it('needs a campus; a user without one gets CAMPUS_REQUIRED', async () => {
      const other = String(b.app.platform.newId());
      await b.infra.admin`INSERT INTO platform.campuses (id, college_id, name, slug)
        VALUES (${other}, ${COLLEGE_ID}, 'Second', ${`s-${other.slice(-12)}`})`;
      const u = await b.signUp();
      await b.completeProfile(u);
      await b.infra.admin`UPDATE identity.users SET campus_id = NULL WHERE id = ${u.id}`;
      const res = await free(u);
      expect(res.body?.error?.code).toBe('CAMPUS_REQUIRED');
    });

    it('Women only works both ways, for the list and for waves', async () => {
      const campus = await newCampus();
      const woman = await person(campus, { gender: 0 });
      const man = await person(campus, { gender: 1 });
      const [w2, w3, w4] = [await person(campus), await person(campus), await person(campus)];
      await free(woman, 'chai', 'women');
      for (const u of [man, w2, w3, w4]) await free(u);
      // She sees only women; he does not see her.
      const hers = await listed(woman);
      expect(hers).not.toContain(man.publicId);
      expect(hers.sort()).toEqual([w2, w3, w4].map((u) => u.publicId).sort());
      expect(await listed(man)).not.toContain(woman.publicId);
      // A wave from him to her does nothing, even when asked directly.
      expect((await wave(man, woman)).body).toEqual({ ok: true });
      expect(await wavesBetween(man, woman)).toHaveLength(0);
    });

    it('Matches only works both ways', async () => {
      const campus = await newCampus();
      const [me, matched, stranger, x, y] = [
        await person(campus),
        await person(campus),
        await person(campus),
        await person(campus),
        await person(campus),
      ];
      await b.match(me, matched);
      await free(me, 'study', 'matches');
      for (const u of [matched, stranger, x, y]) await free(u);
      // Fewer than 3 matches free: quiet for me (the crowd rule still holds).
      expect((await view(me)).body.state).toBe('quiet');
      // The stranger never sees me; my match does.
      expect(await listed(stranger)).not.toContain(me.publicId);
      expect(await listed(matched)).toContain(me.publicId);
      expect((await wave(stranger, me)).body).toEqual({ ok: true });
      expect(await wavesBetween(stranger, me)).toHaveLength(0);
    });

    it('preferences apply both ways (Discover rules)', async () => {
      const campus = await newCampus();
      // She is interested in women only; he is a man.
      const she = await person(campus, { gender: 0, interestedIn: [0] });
      const he = await person(campus, { gender: 1, interestedIn: [0] });
      const [a, c, d] = [await person(campus), await person(campus), await person(campus)];
      for (const u of [she, he, a, c, d]) await free(u);
      expect(await listed(she)).not.toContain(he.publicId);
      expect(await listed(he)).not.toContain(she.publicId);
    });

    it('a block, either way, removes the person at once from the list and from waves', async () => {
      const campus = await newCampus();
      const [me, other, a, c, d] = [
        await person(campus),
        await person(campus),
        await person(campus),
        await person(campus),
        await person(campus),
      ];
      for (const u of [me, other, a, c, d]) await free(u);
      expect(await listed(other)).toContain(me.publicId);
      await wave(other, me);
      expect(await wavesBetween(other, me)).toHaveLength(1);
      await b.call('POST', '/v1/blocks', { token: me.token, body: { targetId: other.publicId } });
      expect(await listed(me)).not.toContain(other.publicId);
      expect(await listed(other)).not.toContain(me.publicId);
      expect((await view(me)).body.waves).toEqual([]);
      await eventually(
        async () => ((await wavesBetween(other, me)).length === 0 ? true : null),
        WAIT_MS,
      );
    });

    it('a ban removes the person at once', async () => {
      const campus = await newCampus();
      const [me, banned, a, c, d] = [
        await person(campus),
        await person(campus),
        await person(campus),
        await person(campus),
        await person(campus),
      ];
      for (const u of [me, banned, a, c, d]) await free(u);
      await listed(banned);
      await wave(banned, me);
      const ban = await b.call('POST', '/v1/admin/bans', {
        token: admin,
        body: { userId: banned.publicId, reason: 'test' },
      });
      expect(ban.status).toBeLessThan(300);
      expect(await listed(me)).not.toContain(banned.publicId);
      expect((await view(me)).body.waves).toEqual([]);
      await eventually(
        async () =>
          (await b.infra.admin`SELECT 1 FROM matching.free_sessions WHERE user_id = ${banned.id}`)
            .length === 0
            ? true
            : null,
        WAIT_MS,
      );
    });

    it('a Radar restriction removes the person at once and refuses them', async () => {
      const campus = await newCampus();
      const [me, kept, a, c, d] = [
        await person(campus),
        await person(campus),
        await person(campus),
        await person(campus),
        await person(campus),
      ];
      for (const u of [me, kept, a, c, d]) await free(u);
      await listed(kept);
      await wave(kept, me);
      expect(await listed(me)).toContain(kept.publicId);
      await b.infra.admin`INSERT INTO safety.feature_restrictions
        (id, user_id, feature, source, trigger, reason, created_by)
        VALUES (${String(b.app.platform.newId())}, ${kept.id}, 'radar', 'admin', 'admin', 'test',
                ${String(b.app.platform.newId())})`;
      // Checked on every read: gone from the list and from waves at once, with no job.
      expect(await listed(me)).not.toContain(kept.publicId);
      expect((await view(me)).body.waves).toEqual([]);
      const refused = await view(kept);
      expect(refused.status).toBe(403);
      expect(refused.body.error.code).toBe('FEATURE_RESTRICTED');
      // "I'm done" still works for them.
      expect((await b.call('DELETE', '/v1/free-now/session', { token: kept.token })).status).toBe(
        200,
      );
    });

    it('waving at someone you were not shown: the same answer, and nothing happens', async () => {
      const campus = await newCampus();
      const elsewhere = await newCampus();
      const [me, a, c, d] = [
        await person(campus),
        await person(campus),
        await person(campus),
        await person(campus),
      ];
      const far = await person(elsewhere);
      const notFree = await person(campus);
      for (const u of [me, a, c, d, far]) await free(u);
      await listed(me);
      const shown = await wave(me, a);
      const hidden = await wave(me, far);
      const idle = await wave(me, notFree);
      const unknown = await b.call('POST', '/v1/free-now/waves', {
        token: me.token,
        body: { targetId: 'aB3dE5fG7hJ9kL1mN3pQ5r' },
        headers: { 'idempotency-key': randomUUID() },
      });
      for (const res of [shown, hidden, idle, unknown]) {
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ ok: true });
      }
      expect(await wavesBetween(me, a)).toHaveLength(1);
      expect(await wavesBetween(me, far)).toHaveLength(0);
      expect(await wavesBetween(me, notFree)).toHaveLength(0);
      // One wave per person per hour.
      await wave(me, a);
      expect(await wavesBetween(me, a)).toHaveLength(1);
      // Waves are not likes.
      expect(
        await b.infra.admin`SELECT 1 FROM matching.swipes WHERE swiper_id = ${me.id}`,
      ).toHaveLength(0);
    });

    it('"Not now" hides the wave for this hour only and is never visible to the sender', async () => {
      const campus = await newCampus();
      const [sender, me, a, c] = [
        await person(campus),
        await person(campus),
        await person(campus),
        await person(campus),
      ];
      for (const u of [sender, me, a, c]) await free(u);
      await listed(sender);
      await wave(sender, me);
      const before = await view(sender);
      const mine = await view(me);
      expect(mine.body.waves).toHaveLength(1);
      const waveId = mine.body.waves[0].waveId;
      const dismissed = await b.call('POST', `/v1/free-now/waves/${waveId}/dismiss`, {
        token: me.token,
        headers: { 'idempotency-key': randomUUID() },
      });
      expect(dismissed.body).toEqual({ ok: true });
      expect((await view(me)).body.waves).toEqual([]);
      const after = await view(sender);
      expect(after.body.people).toEqual(before.body.people);
      expect(
        after.body.people.find((/** @type {any} */ p) => p.card.userId === me.publicId).waved,
      ).toBe(true);
      // No match, no like, nothing in the sender's outbox about it.
      expect(
        await b.infra.admin`SELECT 1 FROM matching.swipes WHERE swiper_id = ${me.id}`,
      ).toHaveLength(0);
    });

    it('a wave back makes one ordinary match; two waves at once make one match', async () => {
      const campus = await newCampus();
      const [a, c, x, y] = [
        await person(campus),
        await person(campus),
        await person(campus),
        await person(campus),
      ];
      for (const u of [a, c, x, y]) await free(u);
      await Promise.all([listed(a), listed(c)]);
      // Simultaneous waves.
      const [w1, w2] = await Promise.all([wave(a, c), wave(c, a)]);
      expect(w1.body).toEqual({ ok: true });
      expect(w2.body).toEqual({ ok: true });
      const matches = await eventually(async () => {
        const rows = await b.infra.admin`SELECT id FROM matching.matches
          WHERE (user_low = ${a.id} AND user_high = ${c.id}) OR (user_low = ${c.id} AND user_high = ${a.id})`;
        return rows.length > 0 ? rows : null;
      }, WAIT_MS);
      expect(matches).toHaveLength(1);
      const intro = await b.call('GET', `/v1/free-now/intro/${matches[0].id}`, { token: a.token });
      expect(intro.body).toEqual({ activity: 'chai' });
      // A wave back through the button, with an explicit answer.
      await listed(x);
      await wave(x, y);
      const yours = await view(y);
      const back = await b.call('POST', `/v1/free-now/waves/${yours.body.waves[0].waveId}/back`, {
        token: y.token,
        headers: { 'idempotency-key': randomUUID() },
      });
      expect(back.status).toBe(200);
      const again = await b.call('POST', `/v1/free-now/waves/${yours.body.waves[0].waveId}/back`, {
        token: y.token,
        headers: { 'idempotency-key': randomUUID() },
      });
      expect(again.body.matchId).toBe(back.body.matchId);
      const [match] = await b.infra
        .admin`SELECT id FROM matching.matches WHERE id = ${back.body.matchId}`;
      expect(match).toBeTruthy();
      await eventually(
        async () =>
          (await b.infra.admin`SELECT 1 FROM chat.conversations WHERE id = ${back.body.matchId}`)
            .length === 1
            ? true
            : null,
        WAIT_MS,
      );
    });

    it('a wave pushes "Someone waved at you on Vouch" with no activity or place', async () => {
      const campus = await newCampus();
      const [a, t, x, y] = [
        await person(campus),
        await person(campus),
        await person(campus),
        await person(campus),
      ];
      const pushToken = `ExponentPushToken[fn-${randomUUID()}]`;
      await b.registerPush(t.token, pushToken);
      for (const u of [a, t, x, y]) await free(u);
      await listed(a);
      await wave(a, t);
      const push = await eventually(
        () => b.pushes.find((p) => p.token === pushToken) ?? null,
        WAIT_MS,
      );
      expect(push.body).toBe('Someone waved at you on Vouch');
      expect(JSON.stringify(push)).not.toMatch(
        /chai|food|walk|study|campus|canteen|[0-9]{1,2}:[0-9]{2}/i,
      );
    }, 60_000);

    it('expired hours and waves stop working without any job', async () => {
      const campus = await newCampus();
      const [me, a, c, d] = [
        await person(campus),
        await person(campus),
        await person(campus),
        await person(campus),
      ];
      for (const u of [me, a, c, d]) await free(u);
      await listed(me);
      await wave(me, a);
      const waveId = (await view(a)).body.waves[0].waveId;
      // Both hours end in the past; no sweeper runs.
      await b.infra.admin`UPDATE matching.free_sessions SET started_at = now() - interval '2 hours',
        ends_at = now() - interval '1 hour' WHERE user_id IN (${me.id}, ${a.id})`;
      await b.infra
        .admin`UPDATE matching.free_waves SET expires_at = now() - interval '1 hour' WHERE sender_id = ${me.id}`;
      expect((await view(me)).body.state).toBe('not_free');
      expect(await listed(c)).not.toContain(me.publicId);
      await free(a);
      expect((await view(a)).body.waves).toEqual([]);
      const back = await b.call('POST', `/v1/free-now/waves/${waveId}/back`, {
        token: a.token,
        headers: { 'idempotency-key': randomUUID() },
      });
      expect(back.body?.error?.code).toBe('NOT_FOUND');
    });

    it('no location column in the new tables', async () => {
      const cols = await b.infra
        .admin`SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema IN ('matching', 'chat')
          AND table_name IN ('free_sessions', 'free_waves', 'meet_places', 'meet_plans', 'meet_statuses')`;
      expect(cols.length).toBeGreaterThan(10);
      for (const c of cols) {
        expect(c.column_name).not.toMatch(
          /lat|lng|lon|geo|distance|location|coord|accuracy|address/i,
        );
      }
    });
  });
});
