// @ts-check
import { RADAR_CONSENT_VERSION } from '@vouch/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLiveStore } from '../../../src/modules/radar/adapters/redis/live.js';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { CLUSTER, startBackend } from '../phase10/harness.js';

const HOME = { lat: 12.9716, lng: 77.5946, accuracyM: 20 };
const TTL_SECONDS = 600;

/**
 * Phase 29, Stage A (ADR 0132): Radar ON is a durable choice; live presence follows the phone's
 * positions and expires when they stop. Covers: on creates presence, a position shows the person
 * and refreshes the expiry, closing the app (no more requests) does not remove them, an expired
 * presence is not found, a quiet phone comes back with its next position, off removes the person
 * before answering and refuses later positions, the 12-hour ceiling, and "nobody" turning it off.
 */
describe('radar presence (Phase 29, Stage A)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof createLiveStore>} */
  let live;
  /** @type {import('ioredis').Redis} */
  let redis;

  beforeAll(async () => {
    b = await startBackend({
      RADAR_ENABLED: 'true',
      RADAR_PING_MIN_SECONDS: '0',
      RADAR_PRESENCE_TTL_SECONDS: String(TTL_SECONDS),
      RADAR_ON_MAX_HOURS: '12',
    });
    redis = b.app.platform.redis.command;
    live = createLiveStore(redis);
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  async function radarUser() {
    const user = await b.signUp();
    await b.completeProfile(user);
    await b.call('POST', '/v1/me/consents/radar', {
      token: user.token,
      body: { textVersion: RADAR_CONSENT_VERSION },
    });
    await b.call('PUT', '/v1/me/radar-settings', {
      token: user.token,
      body: { visibility: 'all_students' },
    });
    return user;
  }
  /** @param {{ token: string }} user */
  const on = (user) => b.call('PUT', '/v1/radar/presence', { token: user.token, body: {} });
  /** @param {{ token: string }} user */
  const off = (user) => b.call('DELETE', '/v1/radar/presence', { token: user.token });
  /** @param {{ token: string }} user */
  const status = (user) => b.call('GET', '/v1/radar/presence', { token: user.token });
  /** @param {{ token: string }} user */
  const ping = (user, position = HOME) =>
    b.call('PUT', '/v1/radar/position', { token: user.token, body: position });
  const found = async () => (await live.around(CLUSTER, HOME, 1000, 300)).map((m) => m.userId);
  /** @param {string} id */
  const enabledAt = async (id) =>
    (await b.infra.admin`SELECT enabled_at FROM radar.settings WHERE user_id = ${id}`)[0]
      ?.enabled_at ?? null;

  it('on: waiting until a position arrives, then visible and findable; the ceiling is 12 hours', async () => {
    const user = await radarUser();
    const turned = await on(user);
    expect(turned.status).toBe(200);
    expect(turned.body).toMatchObject({ on: true, live: 'waiting', visibility: 'all_students' });
    const hours = (Date.parse(turned.body.enabledUntil) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(11.9);
    expect(hours).toBeLessThanOrEqual(12);
    expect(await found()).not.toContain(user.id);
    expect((await ping(user)).status).toBe(200);
    expect((await status(user)).body.live).toBe('visible');
    expect(await found()).toContain(user.id);
    // Only on/off, the ceiling, the visibility and one word: nothing about place or position.
    expect(Object.keys((await status(user)).body).sort()).toEqual([
      'enabledUntil',
      'live',
      'on',
      'visibility',
    ]);
    await off(user);
  });

  it('a position keeps the person present for the TTL; closing the app does not remove them', async () => {
    const user = await radarUser();
    await on(user);
    await ping(user);
    const expiry = Number(await redis.zscore(`radar:exp:${CLUSTER}`, user.id));
    expect(expiry - Date.now()).toBeGreaterThan((TTL_SECONDS - 5) * 1000);
    expect(expiry - Date.now()).toBeLessThanOrEqual(TTL_SECONDS * 1000);
    // No request at all for a while (the app is closed): still present.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(await found()).toContain(user.id);
    // The next position moves the expiry forward.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await ping(user);
    expect(Number(await redis.zscore(`radar:exp:${CLUSTER}`, user.id))).toBeGreaterThan(expiry);
    await off(user);
  });

  it('an expired presence is never found; the next position brings the person back', async () => {
    const user = await radarUser();
    await on(user);
    await ping(user);
    // The phone went quiet past the TTL: the expiry is in the past and the record is gone.
    await redis.zadd(`radar:exp:${CLUSTER}`, Date.now() - 1000, user.id);
    expect(await found()).not.toContain(user.id);
    await redis.del(`radar:u:${user.id}`);
    expect((await status(user)).body).toMatchObject({ on: true, live: 'waiting' });
    // Radar is still on, so a position from the phone puts the person back.
    expect((await ping(user)).status).toBe(200);
    expect(await found()).toContain(user.id);
    await off(user);
  });

  it('off: gone from every live set before the answer, durable, and later positions are refused', async () => {
    const user = await radarUser();
    await on(user);
    await ping(user);
    expect(await found()).toContain(user.id);
    const turned = await off(user);
    expect(turned.body).toEqual({
      on: false,
      live: null,
      enabledUntil: null,
      visibility: 'all_students',
    });
    expect(await found()).not.toContain(user.id);
    expect(await redis.exists(`radar:u:${user.id}`)).toBe(0);
    expect(await redis.zscore(`radar:exp:${CLUSTER}`, user.id)).toBeNull();
    expect(await enabledAt(user.id)).toBeNull();
    // A background position after off is refused, so the phone stops its task.
    const late = await ping(user);
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('RADAR_NOT_ACTIVE');
    expect(await found()).not.toContain(user.id);
    // Off is idempotent.
    expect((await off(user)).status).toBe(200);
  });

  it('turning on again renews the ceiling without moving the presence', async () => {
    const user = await radarUser();
    const first = await on(user);
    await ping(user);
    const expiry = await redis.zscore(`radar:exp:${CLUSTER}`, user.id);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const again = await on(user);
    expect(Date.parse(again.body.enabledUntil)).toBeGreaterThan(
      Date.parse(first.body.enabledUntil),
    );
    expect(await redis.zscore(`radar:exp:${CLUSTER}`, user.id)).toBe(expiry);
    expect(again.body.live).toBe('visible');
    await off(user);
  });

  it('past the 12-hour ceiling Radar is off: positions are refused and the person is removed', async () => {
    const user = await radarUser();
    await on(user);
    await ping(user);
    await b.infra.admin`UPDATE radar.settings SET enabled_at = now() - interval '13 hours'
      WHERE user_id = ${user.id}`;
    expect((await status(user)).body).toMatchObject({ on: false, live: null });
    const refused = await ping(user);
    expect(refused.body.error.code).toBe('RADAR_NOT_ACTIVE');
    expect(await enabledAt(user.id)).toBeNull();
    expect(await found()).not.toContain(user.id);
  });

  it('choosing "nobody" turns Radar off at once', async () => {
    const user = await radarUser();
    await on(user);
    await ping(user);
    await b.call('PUT', '/v1/me/radar-settings', {
      token: user.token,
      body: { visibility: 'nobody' },
    });
    expect(await enabledAt(user.id)).toBeNull();
    expect(await found()).not.toContain(user.id);
    expect((await ping(user)).body.error.code).toBe('RADAR_NOT_ACTIVE');
  });

  it('positions without Radar on are refused; turning on needs consent and a visibility', async () => {
    const user = await radarUser();
    expect((await ping(user)).body.error.code).toBe('RADAR_NOT_ACTIVE');
    const fresh = await b.signUp();
    await b.completeProfile(fresh);
    expect((await on(fresh)).body.error.code).toBe('CONSENT_REQUIRED');
  });
});
