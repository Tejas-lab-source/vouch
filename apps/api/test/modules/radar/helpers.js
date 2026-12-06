// @ts-check
import { RADAR_CONSENT_VERSION } from '@vouch/contracts';
import { expect } from 'vitest';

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
  return { redis, radarUser, start, ping, onRadar, nearby, seen, sessionRaw, dumpRedis };
}
