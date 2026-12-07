// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeCell } from '../../../src/modules/radar/domain/cell.js';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend, WAIT_MS } from '../phase10/harness.js';
import { at, cellsCountedExactly, radarHelpers, RADAR_TEST_SECRETS } from './helpers.js';

/**
 * Radar abuse limits (Phase 18, Stage 3, ADR 0071): the speed check, the hourly cell limit, the
 * private-place state, the per-user rate limit, and that the client is told nothing specific.
 */
describe('radar abuse limits (Phase 18, Stage 3)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof radarHelpers>} */
  let r;
  /** @type {string} */
  let mod;

  beforeAll(async () => {
    b = await startBackend({
      ...RADAR_TEST_SECRETS,
      RADAR_ENABLED: 'true',
      RADAR_PING_MIN_SECONDS: '0',
      RADAR_MAX_CELLS_PER_HOUR: '4',
      RADAR_MAX_CELLS_PER_DAY: '6',
      RADAR_OFFSET_M: '0',
      RADAR_NEARBY_PER_MINUTE: '5',
      RADAR_MAX_SPEED_MPS: '30',
      RADAR_ANOMALY_RESTRICT_COUNT: '3',
    });
    r = radarHelpers(b);
    mod = await (await b.createStaff('moderator')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** What the client must never be told about its own limits. */
  const GIVEAWAY =
    /speed|anomal|frozen|freez|paused|too fast|moved|cells?\b|limit|threshold|per hour|\bkm\b|teleport|implausible/i;
  const sessionOf = async (/** @type {string} */ id) =>
    JSON.parse((await r.sessionRaw(id)) ?? 'null');

  it('a position that implies impossible speed is discarded silently; three in a day restrict Radar for review', async () => {
    const spot = 20;
    const user = await r.radarUser();
    const [watcher] = [await r.radarUser()];
    await r.onRadar(watcher, at(spot, 1));
    const first = await r.onRadar(user, at(spot, 0));
    const home = encodeCell(at(spot, 0).lat, at(spot, 0).lng);
    // Ten cells (about 1.4 km) a moment later: discarded; the answer looks like any other.
    for (let i = 0; i < 2; i += 1) {
      const jump = await r.ping(user, at(spot, 10));
      expect(jump.status).toBe(200);
      expect(jump.body).toEqual(first.body);
      expect(JSON.stringify(jump.body)).not.toMatch(GIVEAWAY);
      // The previous position stays: nothing moved, nobody can see the teleport.
      expect((await sessionOf(user.id)).cell).toBe(home);
      expect((await r.seen(watcher)).bands).toHaveProperty(user.publicId);
    }
    // Two discards are not enough to restrict anybody.
    expect(
      await b.infra.admin`SELECT 1 FROM safety.feature_restrictions WHERE user_id = ${user.id}`,
    ).toHaveLength(0);
    // The third discarded position reaches the limit: the event goes out and safety restricts.
    expect((await r.ping(user, at(spot, 10))).status).toBe(200);
    await eventually(async () => {
      const rows = await b.infra
        .admin`SELECT source, trigger, anomaly_count, review FROM safety.feature_restrictions
          WHERE user_id = ${user.id}`;
      return rows.length === 1 ? rows[0] : null;
    }, WAIT_MS).then((row) =>
      expect(row).toMatchObject({ source: 'auto', trigger: 'anomaly', review: 'pending' }),
    );
    // The restriction waits in the review queue for a moderator.
    const queue = await b.call('GET', '/v1/admin/restrictions?review=pending', { token: mod });
    expect(queue.status).toBe(200);
    expect(JSON.stringify(queue.body)).toContain(user.publicId);
    // The person is out of every result, and every route answers with the generic message only.
    await eventually(async () => ((await r.sessionRaw(user.id)) === null ? true : null), WAIT_MS);
    expect(Object.keys((await r.seen(watcher)).bands)).not.toContain(user.publicId);
    for (const res of [
      await r.start(user),
      await r.ping(user, at(spot, 0)),
      await r.nearby(user),
    ]) {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FEATURE_RESTRICTED');
      expect(JSON.stringify(res.body)).not.toMatch(GIVEAWAY);
      expect(res.body.error.details).toBeUndefined();
    }
  }, 300_000);

  it('moving slowly is never an anomaly (accuracy is forgiven); a walk of 3 cells in a few seconds is fine with poor accuracy', async () => {
    const spot = 21;
    const user = await r.radarUser();
    await r.onRadar(user, at(spot, 0, 100));
    expect((await r.ping(user, at(spot, 1, 100))).status).toBe(200);
    expect((await sessionOf(user.id)).cell).toBe(encodeCell(at(spot, 1).lat, at(spot, 1).lng));
    expect(
      await b.infra.admin`SELECT 1 FROM safety.feature_restrictions WHERE user_id = ${user.id}`,
    ).toHaveLength(0);
  }, 120_000);

  it('more than the cell limit in an hour freezes the person; they are hidden, ignored and NOT restricted; their own view stays on the frozen cell', async () => {
    const spot = 22;
    // Others: two near the frozen cell, two near the cell that would have been reached.
    const make = async (/** @type {number} */ cells) => {
      const user = await r.radarUser();
      await r.onRadar(user, at(spot, cells));
      return user;
    };
    const frozenSide = [await make(6), await make(6)];
    const farSide = [await make(11), await make(11)];
    // The five cells of the walk below are counted exactly (see `radarUserWithExactCells`).
    const user = await r.radarUserWithExactCells(spot, [0, 2, 4, 6, 8]);
    await r.start(user);
    // Hops of 2 cells with poor accuracy: no speed anomaly. Cells 0, 2, 4, 6 are four distinct
    // cells (the limit here), then the fifth freezes.
    for (const cells of [0, 2, 4, 6]) {
      const res = await r.ping(user, at(spot, cells, 200));
      expect(res.body.state).toBe('visible');
    }
    const frozenCell = encodeCell(at(spot, 6).lat, at(spot, 6).lng);
    expect((await sessionOf(user.id)).cell).toBe(frozenCell);
    const fifth = await r.ping(user, at(spot, 8, 200));
    // The answer is exactly like any other: no word about a limit.
    expect(fifth.status).toBe(200);
    expect(fifth.body.state).toBe('visible');
    expect(JSON.stringify(fifth.body)).not.toMatch(GIVEAWAY);
    // Hidden from everyone: the people next to the frozen cell no longer see the person.
    for (const other of [...frozenSide, ...farSide]) {
      expect(Object.keys((await r.seen(other)).bands)).not.toContain(user.publicId);
    }
    // Later positions are ignored, even a return to a known cell, until the freeze ends.
    await r.ping(user, at(spot, 6, 200));
    await r.ping(user, at(spot, 0, 200));
    expect((await sessionOf(user.id)).cell).toBe(frozenCell);
    // NOT restricted: Radar still works for the account.
    expect(
      await b.infra.admin`SELECT 1 FROM safety.feature_restrictions WHERE user_id = ${user.id}`,
    ).toHaveLength(0);
    expect((await b.call('GET', '/v1/radar/session', { token: user.token })).body.state).toBe(
      'visible',
    );
    // The frozen person's own view is computed from the frozen cell only: the two people about
    // 700 m from it are "around" (from the ignored fifth position they would be "nearby").
    const own = await r.seen(user);
    expect(own.state).toBe('visible');
    expect(own.bands).toEqual({
      [frozenSide[0]?.publicId ?? '']: 'nearby',
      [frozenSide[1]?.publicId ?? '']: 'nearby',
      [farSide[0]?.publicId ?? '']: 'around',
      [farSide[1]?.publicId ?? '']: 'around',
    });
    expect(JSON.stringify(own)).not.toMatch(GIVEAWAY);
    // When the hour is over (the keys expire) the next position places the person again.
    await r.redis.del(`radar:freeze:${user.id}`, `radar:cells:${user.id}`);
    expect((await r.ping(user, at(spot, 6, 200))).status).toBe(200);
    const back = await r.seen(frozenSide[0] ?? user);
    expect(Object.keys(back.bands)).not.toContain('none');
  }, 300_000);

  it('a private-place ping removes the person at once and keeps NO cell, current or previous, anywhere', async () => {
    const spot = 23;
    const user = await r.radarUser();
    const watcher = await r.radarUser();
    await r.onRadar(watcher, at(spot, 3));
    await r.onRadar(user, at(spot, 0));
    // A previous accepted cell, then a private place somewhere else.
    expect((await r.ping(user, at(spot, 1, 200))).body.state).toBe('visible');
    const previous = encodeCell(at(spot, 1).lat, at(spot, 1).lng);
    expect(Object.keys((await r.seen(watcher)).bands)).toContain(user.publicId);
    const zone = b.app.platform.newId();
    expect(
      (
        await b.call('PUT', `/v1/me/radar/private-zones/${zone}`, {
          token: user.token,
          body: at(spot, 40),
        })
      ).status,
    ).toBe(200);
    // A ping inside the private place.
    const hidden = await r.ping(user, at(spot, 40, 200));
    expect(hidden.body.state).toBe('hidden');
    // Gone from the GEO index immediately, and the watcher's very next answer drops them.
    expect(
      await r.redis.zscore(`radar:geo:${(await sessionOf(user.id)).cluster}`, user.id),
    ).toBeNull();
    // (The watcher's snapshot is from before; the read-time check sees the hidden session.)
    expect(Object.keys((await r.seen(watcher)).bands)).not.toContain(user.publicId);
    // The session state keeps no cell at all.
    const session = await sessionOf(user.id);
    expect(session.cell).toBeNull();
    expect(session.hidden).toBe(true);
    const current = encodeCell(at(spot, 40).lat, at(spot, 40).lng);
    // Nowhere in Redis: neither the current nor the previous cell, as text.
    const dump = await r.dumpRedis();
    for (const cell of [current, previous]) {
      const lines = dump.split('\n').filter((l) => l.includes(cell));
      expect(lines.map((l) => l.slice(0, 120))).toEqual([]);
    }
    expect(dump).not.toContain(`radar:near:${user.id}`);
    // The person's own answer is the generic hidden state with no cards.
    expect((await r.nearby(user)).body).toEqual({ state: 'hidden', cards: [] });
  }, 300_000);

  it('a frozen person stays frozen after stopping and starting a new session (a restart does not reset the limits)', async () => {
    const spot = 25;
    const user = await r.radarUserWithExactCells(spot, [0, 2, 4, 6, 8]);
    await r.start(user);
    for (const cells of [0, 2, 4, 6]) await r.ping(user, at(spot, cells, 200));
    await r.ping(user, at(spot, 8, 200));
    expect(await r.redis.pttl(`radar:freeze:${user.id}`)).toBeGreaterThan(0);
    await b.call('DELETE', '/v1/radar/session', { token: user.token });
    expect((await r.start(user)).status).toBe(200);
    // The new session is not placed: pings are still ignored, so nobody can see the person.
    await r.ping(user, at(spot, 6, 200));
    expect((await sessionOf(user.id)).cell).toBeNull();
    const watcher = await r.radarUser();
    await r.onRadar(watcher, at(spot, 5));
    expect(Object.keys((await r.seen(watcher)).bands)).not.toContain(user.publicId);
  }, 180_000);

  it('more than the daily limit of distinct cells freezes the person until the 24-hour window clears', async () => {
    const spot = 26;
    const user = await r.radarUserWithExactCells(spot, [0, 2, 4, 6, 8, 10, 12]);
    await r.start(user);
    for (const cells of [0, 2, 4, 6]) await r.ping(user, at(spot, cells, 200));
    // An hour passes (the hourly window expires); the daily one has not.
    await r.redis.del(`radar:cells:${user.id}`);
    for (const cells of [8, 10]) {
      expect((await r.ping(user, at(spot, cells, 200))).status).toBe(200);
    }
    expect(await r.redis.pttl(`radar:freeze:${user.id}`)).toBeLessThan(0);
    // The 7th distinct cell of the day (the limit here is 6) freezes, for much longer than an hour.
    await r.ping(user, at(spot, 12, 200));
    const left = await r.redis.pttl(`radar:freeze:${user.id}`);
    expect(left).toBeGreaterThan(2 * 3_600_000);
    expect(left).toBeLessThanOrEqual(24 * 3_600_000);
    expect((await sessionOf(user.id)).cell).toBe(encodeCell(at(spot, 10).lat, at(spot, 10).lng));
    expect(
      await b.infra.admin`SELECT 1 FROM safety.feature_restrictions WHERE user_id = ${user.id}`,
    ).toHaveLength(0);
  }, 180_000);

  it('root cause of the old flake: the cell counter is a HyperLogLog, and two tags in one register count one short', async () => {
    // Walking to the limit needs five distinct cells counted as five. With five random tags, two
    // share a register about once in 1600 times; the count is then four and the freeze comes one
    // position late. Ids are fixed (not random), so the same one is found on every run.
    const walk = [0, 2, 4, 6, 8];
    let colliding = null;
    for (let n = 0; n < 50_000 && !colliding; n += 1) {
      const id = `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
      if (!(await cellsCountedExactly(r.redis, id, 30, walk))) colliding = id;
    }
    expect(colliding, 'no colliding id in 50000 tries').not.toBeNull();
    // The helper that the limit tests use refuses such a user, and accepts one that counts exactly.
    expect(await cellsCountedExactly(r.redis, /** @type {string} */ (colliding), 30, walk)).toBe(
      false,
    );
    expect(
      await cellsCountedExactly(r.redis, '00000000-0000-4000-8000-ffffffffffff', 30, [0]),
    ).toBe(true);
  }, 120_000);

  it('the per-user rate limit on nearby is enforced (and there is no band parameter)', async () => {
    const spot = 24;
    const user = await r.radarUser();
    await r.onRadar(user, at(spot, 0));
    for (let i = 0; i < 5; i += 1) expect((await r.nearby(user)).status).toBe(200);
    const limited = await r.nearby(user);
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    // There is no `band` parameter (or any query) in the contract: clients filter locally.
    const { getRadarNearby } = await import('@vouch/contracts');
    expect(/** @type {any} */ (getRadarNearby).query).toBeUndefined();
    expect(getRadarNearby.path).toBe('/v1/radar/nearby');
  }, 120_000);
});
