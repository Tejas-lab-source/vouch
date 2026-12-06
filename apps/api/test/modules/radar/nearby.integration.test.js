// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLiveStore } from '../../../src/modules/radar/adapters/redis/live.js';
import { createRadarCrypto } from '../../../src/modules/radar/adapters/crypto.js';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { CLUSTER, startBackend, WAIT_MS } from '../phase10/harness.js';
import { at, radarHelpers } from './helpers.js';

/**
 * `GET /v1/radar/nearby` (Phase 18, Stage 3): bands, the crowd rule, read-time eligibility on
 * every call, matched people, ordering and the shape of the answer.
 */
describe('radar nearby (Phase 18, Stage 3)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof radarHelpers>} */
  let r;
  /** @type {string} */
  let admin;
  /** @type {ReturnType<typeof createLiveStore>} */
  let live;

  beforeAll(async () => {
    b = await startBackend({
      RADAR_ENABLED: 'true',
      RADAR_PING_MIN_SECONDS: '0',
      RADAR_NEARBY_PER_MINUTE: '600',
      RADAR_MAX_SPEED_MPS: '200',
      // Bands are exact in these tests; the offset has its own tests.
      RADAR_OFFSET_M: '0',
    });
    r = radarHelpers(b);
    admin = await (await b.createStaff('admin')).login();
    live = createLiveStore(r.redis);
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** Users at the given offsets (cells north of a spot, optionally cells east), all on Radar. @param {number} spot @param {[number, number?][]} offsets @param {'matches_only' | 'all_students'} [visibility] */
  async function crowd(spot, offsets, visibility = 'all_students') {
    const users = [];
    for (const [north, east] of offsets) {
      const user = await r.radarUser({ visibility });
      await r.onRadar(user, at(spot, north, 20, east ?? 0));
      users.push(user);
    }
    return users;
  }

  it('returns all three bands in one response, with the crowd rule; a lone person is never "very close"', async () => {
    // The viewer and 3 others in one cell (very close, a crowd of 3), 2 at about 350 m
    // (nearby), 1 at about 700 m (around).
    const [viewer, a1, a2, a3, n1, n2, far] = await crowd(1, [
      [0],
      [0],
      [0],
      [0],
      [2.5],
      [2.5, 1],
      [5],
    ]);
    const res = await r.seen(/** @type {any} */ (viewer));
    expect(res.state).toBe('visible');
    expect(res.bands).toEqual({
      [/** @type {any} */ (a1).publicId]: 'very_close',
      [/** @type {any} */ (a2).publicId]: 'very_close',
      [/** @type {any} */ (a3).publicId]: 'very_close',
      [/** @type {any} */ (n1).publicId]: 'nearby',
      [/** @type {any} */ (n2).publicId]: 'nearby',
      [/** @type {any} */ (far).publicId]: 'around',
    });
    // Only two people at 250 m or less: below the crowd of 3, they are shown as "nearby".
    const [v2, c1, c2] = await crowd(2, [[0], [0], [0.4]]);
    expect((await r.seen(/** @type {any} */ (v2))).bands).toEqual({
      [/** @type {any} */ (c1).publicId]: 'nearby',
      [/** @type {any} */ (c2).publicId]: 'nearby',
    });
    // One person alone anywhere inside 1 km is shown in the widest band: no "just one" signal.
    const [v3, lone] = await crowd(3, [[0], [0]]);
    expect((await r.seen(/** @type {any} */ (v3))).bands).toEqual({
      [/** @type {any} */ (lone).publicId]: 'around',
    });
    // Nobody beyond 1 km.
    const [v4, distant] = await crowd(4, [[0], [9]]);
    expect(Object.keys((await r.seen(/** @type {any} */ (v4))).bands)).toEqual([]);
    expect(distant).toBeDefined();
  }, 240_000);

  it('the answer has no coordinates, cells, metres, counts, totals or timestamps', async () => {
    const [viewer, ...others] = await crowd(5, [[0], [0], [0], [0], [2.5], [2.5, 1], [5]]);
    const res = await r.nearby(/** @type {any} */ (viewer));
    expect(Object.keys(res.body).sort()).toEqual(['cards', 'state']);
    expect(res.body.cards).toHaveLength(others.length);
    for (const card of res.body.cards) {
      expect(Object.keys(card).sort()).toEqual([
        'activity',
        'angle',
        'band',
        'card',
        'matchId',
        'relation',
      ]);
      expect(['now', 'recently']).toContain(card.activity);
      expect(Number.isInteger(card.angle) && card.angle >= 0 && card.angle < 360).toBe(true);
    }
    // No key anywhere in the answer says anything about place, distance, size or time.
    /** @type {string[]} */
    const keys = [];
    const walk = (/** @type {any} */ value) => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) {
          keys.push(k);
          walk(v);
        }
      }
    };
    walk(res.body);
    expect(
      keys.filter((k) =>
        /^(lat|lng|lon|latitude|longitude|cell|geohash|distance|metres|meters|bearing|total|count|more|seenAt|at|time|timestamp|accuracy|accuracyM)$/i.test(
          k,
        ),
      ),
    ).toEqual([]);
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}T/); // no timestamps
    // Photo URLs are the only places with long digit strings: nothing else looks like a position.
    expect(text.replace(/"https?:[^"]*"/g, '')).not.toMatch(/\d+\.\d{4,}/);
  }, 240_000);

  it('cards come in a stable pseudo-random order that never follows distance; the angle shares the HMAC', async () => {
    // Eight targets at increasing distances (0 to about 900 m) and three viewers in the same cell.
    const offsets = /** @type {[number, number?][]} */ ([
      [0.1],
      [0.8],
      [1.6],
      [2.4],
      [3.2],
      [4.0],
      [4.8],
      [5.6],
    ]);
    const targets = await crowd(6, offsets);
    const viewers = await crowd(6, [[0], [0], [0]]);
    /** @type {string[][]} */
    const orders = [];
    for (const viewer of viewers) {
      const first = await r.nearby(/** @type {any} */ (viewer));
      const second = await r.nearby(/** @type {any} */ (viewer));
      // Stable: the same order and the same angles on every call in the session.
      expect(second.body.cards).toEqual(first.body.cards);
      const ranks = targets.map((t) => /** @type {any} */ (t).publicId);
      orders.push(
        first.body.cards
          .map((/** @type {any} */ c) => c.card.userId)
          .filter((/** @type {string} */ id) => ranks.includes(id)),
      );
    }
    const rankOf = (/** @type {string} */ id) =>
      targets.findIndex((t) => /** @type {any} */ (t).publicId === id);
    // Not sorted by distance for any viewer (nearest first or farthest first), and the viewers,
    // who are at the same distances from everyone, get different orders.
    for (const order of orders) {
      const ranks = order.map(rankOf);
      const ascending = ranks.every((v, i) => i === 0 || (ranks[i - 1] ?? 0) < v);
      const descending = ranks.every((v, i) => i === 0 || (ranks[i - 1] ?? 0) > v);
      expect(ascending || descending).toBe(false);
    }
    expect(new Set(orders.map((o) => o.join(','))).size).toBeGreaterThan(1);
    // The order and the angle come from one keyed value per (viewer, target, session).
    const crypto = createRadarCrypto('z'.repeat(40), 'a'.repeat(40));
    const one = crypto.cardKey('v', 't', 's');
    expect(crypto.cardKey('v', 't', 's')).toEqual(one);
    expect(crypto.cardKey('v', 't', 's2')).not.toEqual(one);
    expect(crypto.cardKey('v2', 't', 's')).not.toEqual(one);
    expect(crypto.cardKey('v', 't2', 's')).not.toEqual(one);
    expect(one.angle).toBeGreaterThanOrEqual(0);
    expect(one.angle).toBeLessThan(360);
    // A new session gives new angles.
    const [viewer] = viewers;
    const before = (await r.nearby(/** @type {any} */ (viewer))).body.cards.map(
      (/** @type {any} */ c) => c.angle,
    );
    await b.call('DELETE', '/v1/radar/session', { token: /** @type {any} */ (viewer).token });
    await r.onRadar(viewer, at(6, 0));
    const after = (await r.nearby(/** @type {any} */ (viewer))).body.cards.map(
      (/** @type {any} */ c) => c.angle,
    );
    expect(after).not.toEqual(before);
  }, 300_000);

  it('polling gives no extra signal: new arrivals show up only after the viewer’s next position; a person who leaves is gone at once', async () => {
    const [viewer, here] = await crowd(7, [[0], [1]]);
    expect(Object.keys((await r.seen(/** @type {any} */ (viewer))).bands)).toEqual([
      /** @type {any} */ (here).publicId,
    ]);
    const [late] = await crowd(7, [[1.5]]);
    // The same answer however often it is asked, until the viewer's next accepted position.
    for (let i = 0; i < 3; i += 1) {
      expect(Object.keys((await r.seen(/** @type {any} */ (viewer))).bands)).toEqual([
        /** @type {any} */ (here).publicId,
      ]);
    }
    expect((await r.ping(viewer, at(7, 0))).status).toBe(200);
    const next = await r.seen(/** @type {any} */ (viewer));
    expect(Object.keys(next.bands).sort()).toEqual(
      [/** @type {any} */ (here).publicId, /** @type {any} */ (late).publicId].sort(),
    );
    // Someone who turns Radar off disappears from the very next answer (read-time check).
    await b.call('DELETE', '/v1/radar/session', { token: /** @type {any} */ (here).token });
    expect(Object.keys((await r.seen(/** @type {any} */ (viewer))).bands)).toEqual([
      /** @type {any} */ (late).publicId,
    ]);
  }, 240_000);

  it('a viewer who is off, hidden (private place) or has chosen "nobody" sees nothing', async () => {
    const [target] = await crowd(8, [[1]]);
    const viewer = await r.radarUser();
    // Off: no session.
    expect((await r.nearby(viewer)).body).toEqual({ state: 'off', cards: [] });
    await r.onRadar(viewer, at(8, 0));
    expect((await r.seen(viewer)).state).toBe('visible');
    expect(Object.keys((await r.seen(viewer)).bands)).toEqual([
      /** @type {any} */ (target).publicId,
    ]);
    // Hidden: standing in a private place. The answer is the generic state, with no cards.
    await b.call('PUT', `/v1/me/radar/private-zones/${b.app.platform.newId()}`, {
      token: viewer.token,
      body: at(8, 0),
    });
    expect((await r.nearby(viewer)).body).toEqual({ state: 'hidden', cards: [] });
    // And the person in the private place is not shown to anyone either.
    expect(Object.keys((await r.seen(/** @type {any} */ (target))).bands)).toEqual([]);
    // "Nobody": session over, nothing shown.
    await b.call('PUT', '/v1/me/radar-settings', {
      token: viewer.token,
      body: { visibility: 'nobody' },
    });
    expect((await r.nearby(viewer)).body).toEqual({ state: 'off', cards: [] });
  }, 240_000);

  describe('visibility matrix: both settings, matched or not, in both directions', () => {
    it('X sees Y only when X allows Y and Y allows X, with "matches only" meaning an active match', async () => {
      const spot = 9;
      // Two "matches only" and two "all students" people; a stranger pair and matched pairs.
      const [mo1, mo2, all1, all2, mo3] = [
        await r.radarUser({ visibility: 'matches_only' }),
        await r.radarUser({ visibility: 'matches_only' }),
        await r.radarUser({ visibility: 'all_students' }),
        await r.radarUser({ visibility: 'all_students' }),
        await r.radarUser({ visibility: 'matches_only' }),
      ];
      const everyone = [mo1, mo2, all1, all2, mo3];
      // Matches: mo1-mo2 (both "matches only"), mo1-all1, all1-all2.
      const matchOf = new Map([
        ['0-1', await b.match(mo1, mo2)],
        ['0-2', await b.match(mo1, all1)],
        ['2-3', await b.match(all1, all2)],
      ]);
      for (const user of everyone) await r.onRadar(user, at(spot, 0));
      const visibilityOf = [
        'matches_only',
        'matches_only',
        'all_students',
        'all_students',
        'matches_only',
      ];
      const matched = (/** @type {number} */ i, /** @type {number} */ j) =>
        matchOf.has(`${Math.min(i, j)}-${Math.max(i, j)}`);
      const allows = (/** @type {number} */ i, /** @type {number} */ j) =>
        visibilityOf.at(i) === 'all_students' ||
        (visibilityOf.at(i) === 'matches_only' && matched(i, j));
      for (const [i, viewer] of everyone.entries()) {
        const expected = everyone
          .filter((_, j) => j !== i && allows(i, j) && allows(j, i))
          .map((u) => /** @type {any} */ (u).publicId)
          .sort();
        const got = await r.seen(/** @type {any} */ (viewer));
        expect(Object.keys(got.bands).sort(), `viewer ${i}`).toEqual(expected);
        // The relation and the match id are set for matched people only.
        for (const card of got.cards) {
          const j = everyone.findIndex((u) => /** @type {any} */ (u).publicId === card.card.userId);
          expect(card.relation).toBe(matched(i, j) ? 'matched' : 'none');
          expect(card.matchId).toBe(
            matched(i, j) ? matchOf.get(`${Math.min(i, j)}-${Math.max(i, j)}`) : null,
          );
        }
      }
      // Sanity: the matrix is not trivially empty or full.
      expect(Object.keys((await r.seen(/** @type {any} */ (mo3))).bands)).toEqual([]);
      expect(Object.keys((await r.seen(/** @type {any} */ (all1))).bands).length).toBe(2);
    }, 420_000);

    it('"nobody" is invisible to a matched partner, and a matched person still counts towards the crowd rule', async () => {
      const spot = 10;
      const a = await r.radarUser({ visibility: 'all_students' });
      const m = await r.radarUser({ visibility: 'all_students' });
      await b.match(a, m);
      await r.onRadar(a, at(spot, 0));
      await r.onRadar(m, at(spot, 0));
      // A matched person alone in the same cell is not "very close": the crowd rule applies.
      const alone = await r.seen(a);
      expect(alone.bands).toEqual({ [m.publicId]: 'around' });
      expect(alone.cards[0].relation).toBe('matched');
      // Two strangers join them: three people very close, so the matched person is very close too.
      const [s1, s2] = await crowd(spot, [[0], [0]]);
      await r.ping(a, at(spot, 0));
      const three = await r.seen(a);
      expect(three.bands).toEqual({
        [m.publicId]: 'very_close',
        [/** @type {any} */ (s1).publicId]: 'very_close',
        [/** @type {any} */ (s2).publicId]: 'very_close',
      });
      // A matched partner who chose "nobody" is gone.
      await b.call('PUT', '/v1/me/radar-settings', {
        token: m.token,
        body: { visibility: 'nobody' },
      });
      expect(Object.keys((await r.seen(a)).bands)).not.toContain(m.publicId);
    }, 300_000);

    it('a person you passed or liked is excluded; a person who passed you is excluded; a person who liked you (that you have not swiped) is NOT, and a wave back matches', async () => {
      const spot = 11;
      const [v, liked, passed, other, likesMe, passedMe] = /** @type {any[]} */ (
        await crowd(spot, [[0], [0], [0], [0], [0], [0]])
      );
      const swipe = (
        /** @type {any} */ from,
        /** @type {any} */ to,
        /** @type {string} */ direction,
      ) =>
        r.redis.sadd(`discovery:served:${from.id}`, to.id).then(() =>
          b.call('POST', '/v1/swipes', {
            token: from.token,
            body: { swipeId: b.app.platform.newId(), targetId: to.publicId, direction },
          }),
        );
      expect((await swipe(v, liked, 'like')).status).toBe(200);
      expect((await swipe(v, passed, 'pass')).status).toBe(200);
      expect((await swipe(likesMe, v, 'like')).status).toBe(200);
      expect((await swipe(passedMe, v, 'pass')).status).toBe(200);
      // A pass reaches the table through a batch job a few seconds later (a known short lag).
      for (const [from, to] of [
        [v, passed],
        [passedMe, v],
      ]) {
        await eventually(
          async () =>
            (
              await b.infra
                .admin`SELECT 1 FROM matching.swipes WHERE swiper_id = ${from.id} AND target_id = ${to.id}`
            ).length === 1
              ? true
              : null,
          WAIT_MS,
        );
      }
      // Re-ping so the snapshot is rebuilt with the new state of the world.
      await r.ping(v, at(spot, 0));
      expect(Object.keys((await r.seen(v)).bands).sort()).toEqual(
        [other.publicId, likesMe.publicId].sort(),
      );
      // From the other side: the person v liked still sees v (v did not pass them); the one v
      // passed does not; the one who passed v never sees v.
      await r.ping(liked, at(spot, 0));
      await r.ping(passed, at(spot, 0));
      expect(Object.keys((await r.seen(liked)).bands)).toContain(v.publicId);
      expect(Object.keys((await r.seen(passed)).bands)).not.toContain(v.publicId);
      await r.ping(passedMe, at(spot, 0));
      expect(Object.keys((await r.seen(passedMe)).bands)).not.toContain(v.publicId);
    }, 300_000);
  });

  describe('read-time eligibility, even when events lag', () => {
    /**
     * Puts a person back on the map exactly as it was, as if the event that ended their session
     * had not reached radar yet.
     * @param {string} id @param {string | null} raw
     */
    async function restore(id, raw) {
      await live.place(id, JSON.parse(/** @type {string} */ (raw)));
    }
    /** @param {string} id */
    const sessionGone = async (id) => (await r.redis.exists(`radar:u:${id}`)) === 0;

    it('a restricted, banned, blocked, preference-incompatible or opted-out person is not shown, whatever the live set says', async () => {
      const spot = 12;
      const viewer = await r.radarUser();
      await r.onRadar(viewer, at(spot, 0));
      const people = await crowd(spot, [[1], [1], [1], [1], [1]]);
      const [restricted, banned, blocker, blocked, nobody] = /** @type {any[]} */ (people);
      const all = [restricted, banned, blocker, blocked, nobody];
      // A fresh answer includes all five.
      await r.ping(viewer, at(spot, 0));
      expect(Object.keys((await r.seen(viewer)).bands).sort()).toEqual(
        all.map((u) => u.publicId).sort(),
      );
      const raws = new Map();
      for (const u of all) raws.set(u.id, await r.sessionRaw(u.id));

      // Restriction.
      await b.call('POST', '/v1/admin/restrictions', {
        token: admin,
        body: { userId: restricted.publicId, feature: 'radar', reason: 'test' },
      });
      // Ban.
      await b.call('POST', '/v1/admin/bans', {
        token: admin,
        body: { userId: banned.publicId, reason: 'test' },
      });
      // Blocks, in both directions.
      expect(
        (
          await b.call('POST', '/v1/blocks', {
            token: viewer.token,
            body: { targetId: blocked.publicId },
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await b.call('POST', '/v1/blocks', {
            token: blocker.token,
            body: { targetId: viewer.publicId },
          })
        ).status,
      ).toBe(200);
      // "Nobody", written straight to the table (the person's own request would end the session).
      await b.infra
        .admin`UPDATE radar.settings SET visibility = 'nobody' WHERE user_id = ${nobody.id}`;

      // Let any event run, then put every session back as if no event had arrived.
      await eventually(
        async () => ((await sessionGone(restricted.id)) && (await sessionGone(banned.id))) || null,
        WAIT_MS,
      );
      for (const u of all) {
        await live.end(u.id);
        await restore(u.id, raws.get(u.id));
      }
      // No new ping from the viewer, so the snapshot still lists all five: the read-time check
      // must remove every one of them.
      expect(Object.keys((await r.seen(viewer)).bands)).toEqual([]);
    }, 420_000);

    it('a dealbreaker (either direction) removes the person from the answer', async () => {
      const spot = 13;
      const viewer = await r.radarUser({ profile: { lookingFor: 'long_term' } });
      const picky = await r.radarUser({
        profile: { lookingFor: 'new_friends', dealbreakers: ['looking_for'] },
      });
      const fine = await r.radarUser();
      await r.onRadar(picky, at(spot, 1));
      await r.onRadar(fine, at(spot, 1));
      await r.onRadar(viewer, at(spot, 0));
      expect(Object.keys((await r.seen(viewer)).bands)).toEqual([fine.publicId]);
      // Seen from the other side, too: the picky person's own dealbreaker hides both of them.
      expect(Object.keys((await r.seen(picky)).bands)).toEqual([]);
    }, 300_000);

    for (const event of ['consent-withdrawn', 'restricted', 'banned', 'deleted', 'stopped']) {
      it(`${event}: the person is gone from GET /v1/radar/nearby right after the event`, async () => {
        const spot =
          14 + ['consent-withdrawn', 'restricted', 'banned', 'deleted', 'stopped'].indexOf(event);
        const viewer = await r.radarUser();
        const [target, witness] = /** @type {any[]} */ (await crowd(spot, [[1], [1]]));
        await r.onRadar(viewer, at(spot, 0));
        const before = await r.seen(viewer);
        expect(Object.keys(before.bands).sort()).toEqual(
          [target.publicId, witness.publicId].sort(),
        );
        if (event === 'consent-withdrawn') {
          await b.call('DELETE', '/v1/me/consents/radar', { token: target.token });
        } else if (event === 'restricted') {
          await b.call('POST', '/v1/admin/restrictions', {
            token: admin,
            body: { userId: target.publicId, feature: 'radar', reason: 'test' },
          });
        } else if (event === 'banned') {
          await b.call('POST', '/v1/admin/bans', {
            token: admin,
            body: { userId: target.publicId, reason: 'test' },
          });
        } else if (event === 'deleted') {
          expect((await b.call('DELETE', '/v1/me', { token: target.token })).status).toBe(202);
        } else {
          await b.call('DELETE', '/v1/radar/session', { token: target.token });
        }
        await eventually(async () => {
          const now = await r.seen(viewer);
          return Object.keys(now.bands).includes(target.publicId) ? null : now;
        }, WAIT_MS);
        // The others are unaffected.
        expect(Object.keys((await r.seen(viewer)).bands)).toEqual([witness.publicId]);
        // The target's own answer is an empty "off" (or an error for a deleted or banned person).
        const own = await r.nearby(target);
        if (own.status === 200) expect(own.body.cards).toEqual([]);
        expect(CLUSTER).toBeDefined();
      }, 300_000);
    }
  });
});
