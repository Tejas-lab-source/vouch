// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend, WAIT_MS } from '../phase10/harness.js';
import { at, HOME, radarHelpers, RADAR_TEST_SECRETS } from './helpers.js';

/**
 * Phase 29, Stage G: Radar 2.0 end to end for two people, through the public API only, the way
 * the apps call it. A turns Radar on, then "closes the app" (only the background sender keeps
 * sending positions, nothing else is called); B turns Radar on and searches; B likes A; A gets
 * the generic push and sees B in Incoming Likes; A likes back; one match, both told, and they
 * chat. A turns Radar off and is gone from B's next search at once. No raw position is anywhere
 * in a response, a push or Redis.
 */
describe('Radar 2.0 scenario (Phase 29, Stage G)', () => {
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

  /** The raw coordinates sent (spot 97), to four decimals, as they would appear if anything leaked them. */
  const RAW_TEXT = [at(97, 0).lat, at(97, 1).lat, HOME.lng].map((n) => n.toFixed(4));
  /** @param {string} text */
  const hasRaw = (text) => RAW_TEXT.some((needle) => text.includes(needle));

  /** A Radar user with a push token. */
  async function person() {
    const user = await r.radarUser();
    const pushToken = `ExponentPushToken[sc-${randomUUID()}]`;
    await b.registerPush(user.token, pushToken);
    await b.optInPush(user.token, { pushLikesDigest: true });
    return { ...user, pushToken };
  }
  /** @param {{ token: string }} user */
  const presence = (user) => b.call('GET', '/v1/radar/presence', { token: user.token });
  /** @param {{ token: string }} user */
  const turnOn = (user) => b.call('PUT', '/v1/radar/presence', { token: user.token, body: {} });
  /** @param {{ token: string }} user */
  const turnOff = (user) => b.call('DELETE', '/v1/radar/presence', { token: user.token });
  /** @param {{ token: string }} user @param {Record<string, number>} position */
  const send = (user, position) =>
    b.call('PUT', '/v1/radar/position', { token: user.token, body: position });
  /** @param {{ token: string }} user */
  const search = (user) => b.call('POST', '/v1/radar/search', { token: user.token, body: {} });
  /** @param {{ token: string }} user @param {{ publicId: string }} target */
  const like = (user, target) =>
    b.call('POST', '/v1/radar/swipes', {
      token: user.token,
      body: { swipeId: b.app.platform.newId(), targetId: target.publicId, direction: 'like' },
    });
  /** @param {{ token: string }} user */
  const searchIds = async (user) => {
    const res = await search(user);
    expect(res.status).toBe(200);
    return res.body.cards.map((/** @type {any} */ c) => c.card.userId);
  };

  it('on → app closed → search → like → push → Incoming Likes → like back → match → chat → off', async () => {
    const a = await person();
    const bee = await person();
    /** Every response body seen, to scan for raw positions at the end. */
    const seen = /** @type {unknown[]} */ ([]);
    /** @param {any} res */
    const keep = (res) => (seen.push(res.body), res);

    // 1. A turns Radar on: waiting until the first position arrives, then visible, for 12 hours.
    const on = keep(await turnOn(a));
    expect(on.status).toBe(200);
    expect(on.body).toMatchObject({ on: true, live: 'waiting', visibility: 'all_students' });
    const until = Date.parse(on.body.enabledUntil) - Date.now();
    expect(until).toBeGreaterThan(11.9 * 3_600_000);
    expect(until).toBeLessThanOrEqual(12 * 3_600_000 + 5_000);
    expect(keep(await send(a, at(97, 0))).status).toBe(200);
    expect(keep(await presence(a)).body).toMatchObject({ on: true, live: 'visible' });

    // 2. A "closes the app": only the background sender runs (a position a minute, nothing else).
    expect(keep(await send(a, at(97, 0, 25))).status).toBe(200);

    // 3. B turns Radar on and searches: A is there, with a band and nothing finer.
    expect(keep(await turnOn(bee)).status).toBe(200);
    expect(keep(await send(bee, at(97, 1))).status).toBe(200);
    const found = keep(await search(bee));
    expect(found.body.state).toBe('visible');
    const card = found.body.cards.find((/** @type {any} */ c) => c.card.userId === a.publicId);
    expect(card).toBeTruthy();
    expect(['very_close', 'nearby', 'around']).toContain(card.band);
    expect(JSON.stringify(found.body)).not.toMatch(/"(lat|lng|distance\w*|cell|meters?|metres?)"/);

    // 4. B likes A: no match yet; A gets one generic push, B nothing.
    expect(keep(await like(bee, a)).body).toEqual({ matched: false, matchId: null });
    const push = await eventually(
      () => b.pushes.find((p) => p.token === a.pushToken && p.data.type === 'radar.like') ?? null,
      WAIT_MS,
    );
    expect(push.body).toBe('Someone liked you on Vouch');
    expect(JSON.stringify(push)).not.toContain(bee.publicId);
    expect(b.pushes.filter((p) => p.token === bee.pushToken)).toHaveLength(0);

    // 5. A opens Incoming Likes (Radar is still on, the app was closed): B, with no time or place.
    const incoming = keep(await b.call('GET', '/v1/me/radar/likes', { token: a.token }));
    expect(incoming.body.items.map((/** @type {any} */ i) => i.card.userId)).toEqual([
      bee.publicId,
    ]);

    // 6. A likes back: one match, and B (the first liker) is told by the match push.
    const back = keep(await like(a, bee));
    expect(back.body.matched).toBe(true);
    const matchId = back.body.matchId;
    expect(matchId).toEqual(expect.any(String));
    await eventually(
      () => b.pushes.some((p) => p.token === bee.pushToken && p.data.type === 'match.new') || null,
      WAIT_MS,
    );
    const matches = keep(await b.call('GET', '/v1/matches', { token: bee.token }));
    expect(matches.body.items.map((/** @type {any} */ m) => m.matchId)).toContain(matchId);
    expect((await b.call('GET', '/v1/me/radar/likes', { token: a.token })).body.items).toEqual([]);

    // 7. They chat.
    const socket = await b.socket(a.token);
    const ack = await socket.emitWithAck('message.send', {
      conversationId: matchId,
      clientMsgId: randomUUID(),
      kind: 'text',
      body: 'hi from Radar',
    });
    expect(ack.ok).toBe(true);
    const history = await b.call('GET', `/v1/conversations/${matchId}/messages`, {
      token: bee.token,
    });
    expect(history.body.items.map((/** @type {any} */ m) => m.body)).toEqual(['hi from Radar']);

    // 8. A turns Radar off: gone from B's next search at once, and a late position is refused.
    expect(keep(await turnOff(a)).body).toMatchObject({ on: false, live: null });
    expect(await searchIds(bee)).not.toContain(a.publicId);
    expect((await send(a, at(97, 0))).status).not.toBe(200);

    // Nowhere a raw position: responses, pushes, Redis.
    expect(hasRaw(JSON.stringify(seen))).toBe(false);
    expect(hasRaw(JSON.stringify(b.pushes))).toBe(false);
    expect(hasRaw(await r.dumpRedis())).toBe(false);
  }, 180_000);
});
