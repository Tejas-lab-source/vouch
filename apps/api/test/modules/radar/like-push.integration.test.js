// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend, WAIT_MS } from '../phase10/harness.js';
import { at, radarHelpers, RADAR_TEST_SECRETS } from './helpers.js';

/**
 * Phase 29, Stage E (ADR 0136, D2a): the "Someone liked you on Vouch" push. Covers: one generic
 * push per liker and target (no name, place, distance or time), never twice, none for a like
 * that makes a match (the match push says it), none for a wave, and the likes preference and
 * quiet hours hold it back.
 */
describe('radar like push (Phase 29, Stage E)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof radarHelpers>} */
  let r;

  beforeAll(async () => {
    b = await startBackend({
      ...RADAR_TEST_SECRETS,
      RADAR_ENABLED: 'true',
      RADAR_PING_MIN_SECONDS: '0',
      RADAR_OFFSET_M: '0',
      RADAR_NEARBY_PER_MINUTE: '100',
    });
    r = radarHelpers(b);
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** Anything that would say who, where or how near. */
  const REVEALING =
    /near|close|metre|meter|\bkm\b|distance|location|around|band|campus|library|area|[0-9]{1,2}:[0-9]{2}/i;

  /** A Radar user at a spot, with a push token registered. @param {number} spot */
  async function onRadarWithPush(spot) {
    const user = await r.radarUser();
    await r.onRadar(user, at(spot, 0));
    const pushToken = `ExponentPushToken[rl-${randomUUID()}]`;
    await b.registerPush(user.token, pushToken);
    // Phase 33: likes pushes are off by default; these users turned them on.
    await b.call('PUT', '/v1/me/notification-prefs', {
      token: user.token,
      body: {
        pushMatches: true,
        pushMessages: true,
        pushLikesDigest: true,
        quietHours: null,
        timezone: 'Asia/Kolkata',
      },
    });
    return { ...user, pushToken };
  }
  /** @param {{ token: string }} user */
  const search = (user) => b.call('POST', '/v1/radar/search', { token: user.token, body: {} });
  /** @param {{ token: string }} user @param {{ publicId: string }} target @param {'like' | 'pass'} direction */
  const swipe = (user, target, direction = 'like') =>
    b.call('POST', '/v1/radar/swipes', {
      token: user.token,
      body: { swipeId: b.app.platform.newId(), targetId: target.publicId, direction },
    });
  /** @param {string} userId */
  const deliveries = (userId) =>
    b.infra.admin`SELECT template, status, error_code AS "errorCode" FROM notifications.deliveries
      WHERE user_id = ${userId} ORDER BY created_at`;
  /** @param {string} pushToken */
  const pushesTo = (pushToken) => b.pushes.filter((p) => p.token === pushToken);

  it('a Radar like sends one generic push to the person liked, with nothing about who or where, and never twice', async () => {
    const [liker, liked] = [await onRadarWithPush(60), await onRadarWithPush(60)];
    await search(liker);
    expect((await swipe(liker, liked)).body.matched).toBe(false);
    const push = await eventually(() => pushesTo(liked.pushToken)[0] ?? null, WAIT_MS);
    expect(push.title).toBe('Vouch');
    expect(push.body).toBe('Someone liked you on Vouch');
    const text = JSON.stringify(push);
    expect(text).not.toMatch(REVEALING);
    expect(text).not.toContain(liker.publicId);
    expect(text).not.toContain(liker.id);
    // The liker is told nothing.
    expect(pushesTo(liker.pushToken)).toHaveLength(0);
    // The same like again, and the like stored afresh after being removed: still one push.
    await swipe(liker, liked);
    await b.infra
      .admin`DELETE FROM matching.swipes WHERE swiper_id = ${liker.id} AND target_id = ${liked.id}`;
    await search(liker);
    await swipe(liker, liked);
    await new Promise((done) => setTimeout(done, 1_500));
    expect(pushesTo(liked.pushToken)).toHaveLength(1);
    expect(await deliveries(liked.id)).toEqual([
      { template: 'radar.like', status: 'sent', errorCode: null },
    ]);
  }, 120_000);

  it('a like that makes a match sends the match push only; a pass sends nothing', async () => {
    const [first, second, passer] = [
      await onRadarWithPush(61),
      await onRadarWithPush(61),
      await onRadarWithPush(61),
    ];
    await search(first);
    await swipe(first, second);
    await eventually(() => pushesTo(second.pushToken)[0] ?? null, WAIT_MS);
    // The like back makes the match: the first liker gets the match push, nobody a like push.
    expect((await swipe(second, first)).body.matched).toBe(true);
    await eventually(() => pushesTo(first.pushToken)[0] ?? null, WAIT_MS);
    await new Promise((done) => setTimeout(done, 1_000));
    expect((await deliveries(first.id)).map((d) => d.template)).toEqual(['match.radar']);
    expect((await deliveries(second.id)).map((d) => d.template)).toEqual(['radar.like']);
    // A pass is never announced.
    await search(passer);
    await swipe(passer, first, 'pass');
    await new Promise((done) => setTimeout(done, 1_000));
    expect((await deliveries(first.id)).map((d) => d.template)).toEqual(['match.radar']);
  }, 120_000);

  it('a one-sided wave stays silent', async () => {
    const [waver, target] = [await onRadarWithPush(62), await onRadarWithPush(62)];
    await r.seen(waver);
    expect(
      (
        await b.call('POST', '/v1/radar/waves', {
          token: waver.token,
          body: { targetId: target.publicId },
        })
      ).status,
    ).toBe(200);
    await new Promise((done) => setTimeout(done, 1_500));
    expect(pushesTo(target.pushToken)).toHaveLength(0);
    expect(await deliveries(target.id)).toEqual([]);
  }, 120_000);

  it('the likes preference turns it off, and quiet hours hold it back', async () => {
    const [liker, optedOut, sleeping] = [
      await onRadarWithPush(63),
      await onRadarWithPush(63),
      await onRadarWithPush(63),
    ];
    const prefs = (/** @type {{ token: string }} */ user, /** @type {any} */ body) =>
      b.call('PUT', '/v1/me/notification-prefs', { token: user.token, body });
    const base = { pushMatches: true, pushMessages: true, timezone: 'Asia/Kolkata' };
    expect(
      (await prefs(optedOut, { ...base, pushLikesDigest: false, quietHours: null })).status,
    ).toBe(200);
    expect(
      (
        await prefs(sleeping, {
          ...base,
          pushLikesDigest: true,
          quietHours: { startMinute: 0, endMinute: 1439 },
        })
      ).status,
    ).toBe(200);
    await search(liker);
    await swipe(liker, optedOut);
    await swipe(liker, sleeping);
    await eventually(async () => (await deliveries(sleeping.id)).length === 1 || null, WAIT_MS);
    await eventually(async () => (await deliveries(optedOut.id)).length === 1 || null, WAIT_MS);
    expect(await deliveries(optedOut.id)).toEqual([
      { template: 'radar.like', status: 'suppressed', errorCode: 'preference' },
    ]);
    expect(await deliveries(sleeping.id)).toEqual([
      { template: 'radar.like', status: 'suppressed', errorCode: 'quiet_hours' },
    ]);
    expect(pushesTo(optedOut.pushToken)).toHaveLength(0);
    expect(pushesTo(sleeping.pushToken)).toHaveLength(0);
  }, 120_000);
});
