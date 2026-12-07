// @ts-check
import { RADAR_CONSENT_VERSION } from '@vouch/contracts';
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { createRadarCrypto } from '../../../src/modules/radar/adapters/crypto.js';
import { encodeCell } from '../../../src/modules/radar/domain/cell.js';

/**
 * Fixed Radar secrets for tests that count distinct cells. The hourly and daily cell limits count a
 * keyed tag per cell in a HyperLogLog (ADR 0071); the test needs to know the tags, so it sets the
 * secrets itself instead of using the development defaults.
 */
export const RADAR_TEST_SECRETS = {
  RADAR_ZONE_SECRET: 'test-radar-zone-secret-0000000000000000000',
  RADAR_ANGLE_SECRET: 'test-radar-angle-secret-000000000000000000',
};

/**
 * Whether the cell limits' HyperLogLog counts exactly these cells for this user: the keyed tags
 * are computed as the app computes them and counted in a scratch key. False when two tags share a
 * register (the count would be one short).
 * @param {import('ioredis').Redis} redis @param {string} userId @param {number} spot @param {number[]} cells
 */
export async function cellsCountedExactly(redis, userId, spot, cells) {
  const crypto = createRadarCrypto(
    RADAR_TEST_SECRETS.RADAR_ZONE_SECRET,
    RADAR_TEST_SECRETS.RADAR_ANGLE_SECRET,
  );
  const scratch = `radar:test:hll:${randomUUID()}`;
  const tags = cells.map((c) => {
    const p = at(spot, c);
    return crypto.cellTag(userId, encodeCell(p.lat, p.lng));
  });
  await redis.pfadd(scratch, ...tags);
  const counted = await redis.pfcount(scratch);
  await redis.del(scratch);
  return counted === cells.length;
}

/** About one grid cell (137 m) in degrees of latitude. */
export const CELL = 0.00137;
export const HOME = { lat: 12.9716, lng: 77.5946 };

/**
 * A position `cells` grid cells north of a spot. Each test uses its own spot, 5.5 km apart, so
 * tests that share one Redis never see each other.
 * @param {number} spot @param {number} cells @param {number} [accuracyM] @param {number} [east]
 */
export const at = (spot, cells, accuracyM = 20, east = 0) => ({
  lat: HOME.lat + spot * 0.05 + cells * CELL,
  lng: HOME.lng + east * CELL,
  accuracyM,
});

/**
 * Helpers shared by the Radar integration tests (Stage 3).
 * @param {Awaited<ReturnType<typeof import('../phase10/harness.js').startBackend>>} b
 */
export function radarHelpers(b) {
  const redis = b.app.platform.redis.command;

  /**
   * A user with a complete profile, the Radar consent and a chosen visibility.
   * @param {{ visibility?: 'matches_only' | 'all_students' | 'nobody', profile?: Record<string, unknown> }} [opts]
   */
  async function radarUser({ visibility = 'all_students', profile } = {}) {
    const user = await b.signUp();
    await b.completeProfile(user);
    if (profile) {
      const patched = await b.call('PATCH', '/v1/me/profile', { token: user.token, body: profile });
      expect(patched.status).toBe(200);
    }
    const consent = await b.call('POST', '/v1/me/consents/radar', {
      token: user.token,
      body: { textVersion: RADAR_CONSENT_VERSION },
    });
    expect(consent.status).toBe(200);
    const set = await b.call('PUT', '/v1/me/radar-settings', {
      token: user.token,
      body: { visibility },
    });
    expect(set.status).toBe(200);
    return user;
  }
  /**
   * A Radar user whose first `cells.length` cells are counted exactly by the cell limits.
   *
   * The limits count a keyed tag per cell in a Redis HyperLogLog, which is exact for a handful of
   * tags except when two of them land in the same one of its 16384 registers (about 1 in 1600 for
   * five tags): the count is then one short and the limit trips one position late. That is fine
   * for the product (an approximate count is the point of the design) but it made the tests that
   * walk exactly to the limit fail about once in two thousand runs. Tags depend on the user id and
   * the secrets, so the test computes them (same code as the app) and asks a scratch HyperLogLog;
   * a user whose tags collide is skipped before anything is sent.
   * @param {number} spot @param {number[]} cells Offsets (in cells) the test will visit, with `at`.
   * @param {Parameters<typeof radarUser>[0]} [opts]
   */
  async function radarUserWithExactCells(spot, cells, opts) {
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const user = await radarUser(opts);
      if (await cellsCountedExactly(redis, user.id, spot, cells)) return user;
    }
    throw new Error('no user with collision-free cell tags in 25 tries');
  }
  /** @param {{ token: string }} user @param {Record<string, unknown>} [body] */
  const start = (user, body = {}) =>
    b.call('POST', '/v1/radar/session', { token: user.token, body });
  /** @param {{ token: string }} user @param {Record<string, number>} position */
  const ping = (user, position) =>
    b.call('PUT', '/v1/radar/position', { token: user.token, body: position });
  /** Starts a session and sends the first position. @param {any} user @param {Record<string, number>} position */
  async function onRadar(user, position) {
    const started = await start(user);
    expect(started.status).toBe(200);
    const sent = await ping(user, position);
    expect(sent.status).toBe(200);
    return sent;
  }
  /** @param {{ token: string }} user */
  const nearby = (user) => b.call('GET', '/v1/radar/nearby', { token: user.token });
  /** The public ids a viewer sees, by band. @param {{ token: string }} user */
  async function seen(user) {
    const res = await nearby(user);
    expect(res.status).toBe(200);
    /** @type {Record<string, string>} */
    const bands = {};
    for (const c of res.body.cards) bands[c.card.userId] = c.band;
    return { state: /** @type {string} */ (res.body.state), bands, cards: res.body.cards };
  }
  /** @param {string} userId */
  const sessionRaw = (userId) => redis.get(`radar:u:${userId}`);
  /** Every Redis key and value as text, for scans. */
  async function dumpRedis() {
    let text = '';
    for (const key of await redis.keys('*')) {
      const type = await redis.type(key);
      /** @type {any} */
      const value =
        type === 'string'
          ? await redis.get(key)
          : type === 'zset'
            ? await /** @type {any} */ (redis).zrange(key, 0, -1, 'WITHSCORES')
            : type === 'set'
              ? await redis.smembers(key)
              : type === 'hash'
                ? await redis.hgetall(key)
                : type === 'list'
                  ? await redis.lrange(key, 0, -1)
                  : null;
      text += `${key} ${JSON.stringify(value)}\n`;
    }
    return text;
  }
  return {
    redis,
    radarUser,
    radarUserWithExactCells,
    start,
    ping,
    onRadar,
    nearby,
    seen,
    sessionRaw,
    dumpRedis,
  };
}
