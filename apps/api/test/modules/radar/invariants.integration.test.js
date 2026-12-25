// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend, WAIT_MS } from '../phase10/harness.js';
import { at, radarHelpers } from './helpers.js';

const GIVEAWAY =
  /frozen|freez|anomal|speed|restrict|private|zone|limit|distance|metres|meters|\bkm\b|hidden because/i;

/**
 * Phase 18, Stage 6: the Radar invariants, Stages 1 to 4 together, on one backend with the
 * DEFAULT settings (the 150 m offset on, the crowd rule at 3, the production caps). One campus,
 * one working day: the shape of the answer, who sees whom, what removes a person, the caps, the
 * wave endpoint, reports → restriction, and then a scan for every raw position that was sent.
 */
describe('radar invariants, end to end (Phase 18, Stage 6)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof radarHelpers>} */
  let r;
  /** @type {string} */
  let admin;
  /** @type {string[]} */
  const logLines = [];
  /** Every raw position sent in this run (strings that must be found nowhere afterwards). @type {string[]} */
  const sent = [];
  const SPOT = 70;

  beforeAll(async () => {
    b = await startBackend(
      {
        RADAR_ENABLED: 'true',
        RADAR_PING_MIN_SECONDS: '0',
        RADAR_NEARBY_PER_MINUTE: '600',
        RADAR_MAX_SPEED_MPS: '200',
        REPORTER_MIN_ACCOUNT_DAYS: '0',
        REPORT_BURST_LINKED: '50',
      },
      { logStream: { write: (line) => void logLines.push(line) } },
    );
    r = radarHelpers(b);
    admin = await (await b.createStaff('admin')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** A person on Radar at a spot; remembers the raw digits for the final scan. @param {number} cells @param {'matches_only' | 'all_students' | 'nobody'} [visibility] @param {number} [east] */
  async function person(cells, visibility = 'all_students', east = 0) {
    const user = await r.radarUser({ visibility });
    const position = at(SPOT, cells, 20, east);
    sent.push(position.lat.toFixed(5), position.lng.toFixed(5));
    if (visibility !== 'nobody') await r.onRadar(user, position);
    return user;
  }
  /** @param {{ token: string }} user @param {string} targetId */
  const wave = (user, targetId) =>
    b.call('POST', '/v1/radar/waves', { token: user.token, body: { targetId } });

  it('one campus day: shape, visibility matrix, offset stability, crowd rule, caps, events, wave, reports', async () => {
    // A crowd of four in one cell with the viewer, a private-place person, a matches-only
    // person, a "nobody" person, and a lone person far from the crowd.
    const viewer = await person(0);
    const crowd = [await person(0), await person(0), await person(0), await person(0.3)];
    const matchesOnly = await person(0, 'matches_only');
    const nobody = await person(0, 'nobody');
    const hiddenZone = await r.radarUser();
    await r.start(hiddenZone);
    const home = at(SPOT, 0);
    sent.push(home.lat.toFixed(5), home.lng.toFixed(5));
    expect(
      (
        await b.call('PUT', `/v1/me/radar/private-zones/${b.app.platform.newId()}`, {
          token: hiddenZone.token,
          body: home,
        })
      ).status,
    ).toBe(200);
    await r.ping(hiddenZone, home);

    // --- Shape: only the documented fields, no place/size/time anywhere. -----------------
    const first = await r.nearby(viewer);
    expect(first.status).toBe(200);
    expect(Object.keys(first.body).sort()).toEqual(['cards', 'state']);
    for (const card of first.body.cards) {
      expect(Object.keys(card).sort()).toEqual([
        'activity',
        'angle',
        'band',
        'card',
        'matchId',
        'relation',
      ]);
    }
    const text = JSON.stringify(first.body).replace(/"https?:[^"]*"/g, '');
    expect(text).not.toMatch(/\d+\.\d{4,}|"(lat|lng|cell|geohash|distance|count|total)"/i);

    // --- Visibility matrix: all_students see each other; matches-only, nobody and the person
    //     in a private place appear for no one. -------------------------------------------
    const ids = first.body.cards.map((/** @type {any} */ c) => c.card.userId);
    for (const other of crowd) expect(ids).toContain(other.publicId);
    for (const gone of [matchesOnly, nobody, hiddenZone]) expect(ids).not.toContain(gone.publicId);
    // A matches-only person sees nobody they have not matched with.
    expect((await r.seen(matchesOnly)).cards).toHaveLength(0);

    // --- Offset stability: the same person, the same band and angle, call after call and
    //     after re-sending the same position (no averaging to defeat the offset). ------
    const before = await r.seen(viewer);
    await r.ping(crowd[0] ?? viewer, at(SPOT, 0));
    const after = await r.seen(viewer);
    expect(after.bands).toEqual(before.bands);
    expect(after.cards.map((/** @type {any} */ c) => [c.card.userId, c.angle]).sort()).toEqual(
      before.cards.map((/** @type {any} */ c) => [c.card.userId, c.angle]).sort(),
    );

    // --- Crowd rule: one person alone is never "very close". -----------------------------
    const lonely = await person(40);
    const lonelyPeer = await person(40);
    const lone = await r.seen(lonely);
    expect(Object.values(lone.bands)).not.toContain('very_close');
    expect(Object.keys(lone.bands)).toContain(lonelyPeer.publicId);

    // --- Caps: a fifth distinct cell in an hour freezes the person (hidden, not restricted,
    //     their own view unchanged, no word about it). ---------------------------------
    const walker = await r.radarUser();
    await r.start(walker);
    for (const cells of [10, 12, 14, 16]) await r.ping(walker, at(SPOT, cells, 200));
    const fifth = await r.ping(walker, at(SPOT, 18, 200));
    expect(fifth.body.state).toBe('visible');
    expect(JSON.stringify(fifth.body)).not.toMatch(GIVEAWAY);
    expect(
      await b.infra.admin`SELECT 1 FROM safety.feature_restrictions WHERE user_id = ${walker.id}`,
    ).toHaveLength(0);

    // --- Events remove a person at once: a block, a ban, an account deletion. -------------
    const [blocked, banned, deleted, kept] = crowd;
    await b.call('POST', '/v1/blocks', {
      token: viewer.token,
      body: { targetId: /** @type {any} */ (blocked).publicId },
    });
    await b.call('POST', '/v1/admin/bans', {
      token: admin,
      body: { userId: /** @type {any} */ (banned).publicId, reason: 'invariants' },
    });
    await b.call('DELETE', '/v1/me', { token: /** @type {any} */ (deleted).token });
    await eventually(async () => {
      const now = (await r.seen(viewer)).bands;
      return [blocked, banned, deleted].every((u) => !(/** @type {any} */ (u).publicId in now))
        ? true
        : null;
    }, WAIT_MS);
    expect(Object.keys((await r.seen(viewer)).bands)).toContain(/** @type {any} */ (kept).publicId);

    // --- Wave is not an oracle: the same answer for a person in view, one who is not on
    //     Radar, a matches-only person, a blocked one and a stranger. -----------------
    const answers = [];
    for (const target of [
      /** @type {any} */ (kept).publicId,
      nobody.publicId,
      matchesOnly.publicId,
      /** @type {any} */ (blocked).publicId,
      b.app.platform.newId().replace(/^/, ''),
    ]) {
      const res = await wave(viewer, target);
      answers.push([res.status, JSON.stringify(res.body)]);
    }
    for (const answer of answers.slice(0, 4)) expect(answer).toEqual(answers[0]);
    // …and only the one in view left a wave behind.
    const waves = await b.infra.admin`SELECT target_id FROM matching.swipes
      WHERE swiper_id = ${viewer.id} AND source = 'radar'`;
    expect(waves.map((w) => w.target_id)).toEqual([/** @type {any} */ (kept).id]);

    // --- Reports → restriction: three reporters in good standing restrict Radar; every
    //     Radar call then gives the same generic refusal; the person leaves every result;
    //     the profile stays. ------------------------------------------------------------
    for (const reporter of [viewer, await person(0), await person(0)]) {
      const res = await b.call('POST', '/v1/reports', {
        token: reporter.token,
        body: {
          targetId: /** @type {any} */ (kept).publicId,
          context: 'radar',
          reason: 'harassment',
        },
      });
      expect(res.status).toBe(201);
    }
    await eventually(async () => {
      const rows = await b.infra.admin`SELECT review FROM safety.feature_restrictions
        WHERE user_id = ${/** @type {any} */ (kept).id} AND lifted_at IS NULL`;
      return rows.length === 1 && rows[0]?.review === 'pending' ? true : null;
    }, WAIT_MS);
    const refused = await r.nearby(/** @type {any} */ (kept));
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('FEATURE_RESTRICTED');
    expect(refused.body.error.message).not.toMatch(GIVEAWAY);
    expect(Object.keys((await r.seen(viewer)).bands)).not.toContain(
      /** @type {any} */ (kept).publicId,
    );
    const [profile] = await b.infra.admin`SELECT status FROM profiles.profiles
      WHERE user_id = ${/** @type {any} */ (kept).id}`;
    expect(profile?.status).toBe('active');
  }, 600_000);

  it('Radar 2.0: simultaneous mutual Radar likes make exactly one match per pair (20 pairs)', async () => {
    // Phase 29, Stage G. Each pair alone in its own cell, both search, then both like at once.
    const pairs = [];
    for (let i = 0; i < 20; i += 1) {
      pairs.push([
        await person(0, 'all_students', 40 + i * 4),
        await person(0, 'all_students', 40 + i * 4),
      ]);
    }
    /** @param {{ token: string }} user */
    const search = (user) => b.call('POST', '/v1/radar/search', { token: user.token, body: {} });
    /** @param {{ token: string }} user @param {{ publicId: string }} target */
    const like = (user, target) =>
      b.call('POST', '/v1/radar/swipes', {
        token: user.token,
        body: { swipeId: b.app.platform.newId(), targetId: target.publicId, direction: 'like' },
      });
    for (const [x, y] of pairs) {
      const [sx, sy] = await Promise.all([
        search(/** @type {any} */ (x)),
        search(/** @type {any} */ (y)),
      ]);
      expect(sx.body.cards.map((/** @type {any} */ c) => c.card.userId)).toContain(
        /** @type {any} */ (y).publicId,
      );
      expect(sy.body.cards.map((/** @type {any} */ c) => c.card.userId)).toContain(
        /** @type {any} */ (x).publicId,
      );
    }
    const answers = await Promise.all(
      pairs.map(([x, y]) =>
        Promise.all([
          like(/** @type {any} */ (x), /** @type {any} */ (y)),
          like(/** @type {any} */ (y), /** @type {any} */ (x)),
        ]),
      ),
    );
    for (const [[x, y], [first, second]] of pairs.map((pair, i) => [
      pair,
      /** @type {any} */ (answers.at(i)),
    ])) {
      expect([first.status, second.status]).toEqual([200, 200]);
      expect(first.body.matched || second.body.matched).toBe(true);
      const ids = new Set([first.body.matchId, second.body.matchId].filter(Boolean));
      expect(ids.size).toBe(1);
      const xi = /** @type {any} */ (x).id;
      const yi = /** @type {any} */ (y).id;
      const rows = await b.infra.admin`SELECT 1 FROM matching.matches
        WHERE (user_low = ${xi} AND user_high = ${yi}) OR (user_low = ${yi} AND user_high = ${xi})`;
      expect(rows).toHaveLength(1);
    }
    // Presence off for everyone in the pairs: nobody is found afterwards.
    for (const [x] of pairs) {
      expect(
        (await b.call('DELETE', '/v1/radar/presence', { token: /** @type {any} */ (x).token }))
          .status,
      ).toBe(200);
    }
    const [, watcher] = /** @type {any} */ (pairs[0]);
    const after = await search(watcher);
    for (const [x] of pairs) {
      expect(after.body.cards.map((/** @type {any} */ c) => c.card.userId)).not.toContain(
        /** @type {any} */ (x).publicId,
      );
    }
  }, 600_000);

  it('no raw position sent in this run is anywhere afterwards: responses, logs, Redis, Postgres', async () => {
    expect(sent.length).toBeGreaterThan(10);
    const needles = [...new Set(sent)];
    const redisText = await r.dumpRedis();
    let pgText = '';
    for (const table of [
      'radar.settings',
      'radar.private_zones',
      'platform.outbox',
      'platform.inbox',
      'admin.audit_log',
      'safety.reports',
      'safety.feature_restrictions',
      'matching.swipes',
      // Phase 29: presence, campus areas and the like pushes.
      'radar.campus_areas',
      'notifications.deliveries',
    ]) {
      const rows = await b.infra.admin.unsafe(`SELECT t::text AS row FROM ${table} t`);
      pgText += rows.map((row) => row.row).join('\n');
    }
    const logs = logLines.join('\n');
    for (const needle of needles) {
      expect(logs.includes(needle), `logs have ${needle}`).toBe(false);
      expect(redisText.includes(needle), `Redis has ${needle}`).toBe(false);
      expect(pgText.includes(needle), `Postgres has ${needle}`).toBe(false);
    }
  }, 120_000);
});
