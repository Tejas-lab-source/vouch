// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend, WAIT_MS } from '../phase10/harness.js';
import { createLiveStore } from '../../../src/modules/radar/adapters/redis/live.js';
import { at, radarHelpers } from './helpers.js';

/**
 * Waves (Phase 18, Stage 4, ADR 0066): not an oracle, silent when one-sided, a normal match when
 * mutual, limited, and recorded with source `radar`.
 */
describe('radar waves (Phase 18, Stage 4)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof radarHelpers>} */
  let r;

  beforeAll(async () => {
    b = await startBackend({
      RADAR_ENABLED: 'true',
      RADAR_PING_MIN_SECONDS: '0',
      RADAR_NEARBY_PER_MINUTE: '600',
      RADAR_MAX_SPEED_MPS: '200',
      RADAR_OFFSET_M: '0',
      RADAR_WAVES_PER_DAY: '4',
    });
    r = radarHelpers(b);
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {{ token: string }} user @param {string} targetId */
  const wave = (user, targetId) =>
    b.call('POST', '/v1/radar/waves', { token: user.token, body: { targetId } });
  /** @param {string} swiperId @param {string} targetId */
  const waveRows = (swiperId, targetId) =>
    b.infra.admin`SELECT direction, source FROM matching.swipes
      WHERE swiper_id = ${swiperId} AND target_id = ${targetId}`;
  /** @param {string} a @param {string} c */
  const matchRows = (a, c) =>
    b.infra.admin`SELECT id FROM matching.matches
      WHERE (user_low = ${a} AND user_high = ${c}) OR (user_low = ${c} AND user_high = ${a})`;

  it('is not an oracle: the same status and body for an eligible, absent, hidden, blocked, unknown or repeated target', async () => {
    const spot = 40;
    const viewer = await r.radarUser();
    const eligible = await r.radarUser();
    const absent = await r.radarUser();
    const matchesOnly = await r.radarUser({ visibility: 'matches_only' });
    const blocked = await r.radarUser();
    for (const [user, cells] of /** @type {const} */ ([
      [eligible, 2],
      [matchesOnly, 3],
      [blocked, 4],
    ])) {
      await r.onRadar(user, at(spot, cells));
    }
    await r.onRadar(viewer, at(spot, 0));
    expect(
      (
        await b.call('POST', '/v1/blocks', {
          token: viewer.token,
          body: { targetId: blocked.publicId },
        })
      ).status,
    ).toBe(200);
    expect(Object.keys((await r.seen(viewer)).bands)).toContain(eligible.publicId);

    const answers = [];
    for (const target of [
      eligible.publicId,
      absent.publicId,
      matchesOnly.publicId,
      blocked.publicId,
      'AAAAAAAAAAAAAAAAAAAAAA',
      eligible.publicId,
    ]) {
      answers.push(await wave(viewer, target));
    }
    for (const answer of answers) {
      expect(answer.status).toBe(200);
      expect(answer.body).toEqual({ ok: true });
    }
    // Only the eligible one counted.
    expect(await waveRows(viewer.id, eligible.id)).toEqual([{ direction: 1, source: 'radar' }]);
    for (const other of [absent, matchesOnly, blocked]) {
      expect(await waveRows(viewer.id, other.id)).toHaveLength(0);
    }
  }, 180_000);

  it('a one-sided wave is silent: no push, no like count, no backlog, nothing the other person can see', async () => {
    const spot = 41;
    const viewer = await r.radarUser();
    const target = await r.radarUser();
    const pushToken = `ExponentPushToken[w-${randomUUID()}]`;
    await b.registerPush(target.token, pushToken);
    await r.onRadar(target, at(spot, 2));
    await r.onRadar(viewer, at(spot, 0));
    const before = await r.seen(target);
    expect((await wave(viewer, target.publicId)).status).toBe(200);
    expect(await waveRows(viewer.id, target.id)).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(b.pushes.filter((p) => p.token === pushToken)).toHaveLength(0);
    expect(
      await b.infra.admin`SELECT 1 FROM notifications.deliveries WHERE user_id = ${target.id}`,
    ).toHaveLength(0);
    // Recommendations ignore it (the consumers skip `source: 'radar'`).
    expect(
      await b.infra
        .admin`SELECT 1 FROM discovery.interactions WHERE user_id = ${viewer.id} AND target_id = ${target.id}`,
    ).toHaveLength(0);
    const likes = await b.call('GET', '/v1/me/likes/count', { token: target.token });
    expect(likes.body.count).toBe(0);
    expect(
      await b.infra.admin`SELECT 1 FROM matching.like_backlog_v WHERE user_id = ${target.id}`,
    ).toHaveLength(0);
    // The target's own Radar result is not changed by being waved at.
    expect(await r.seen(target)).toEqual({ ...before, cards: expect.anything() });
    expect(await matchRows(viewer.id, target.id)).toHaveLength(0);
  }, 180_000);

  it('a mutual wave is an ordinary match; the push says "You matched on Radar" and nothing about place', async () => {
    const spot = 42;
    const first = await r.radarUser();
    const second = await r.radarUser();
    const pushToken = `ExponentPushToken[m-${randomUUID()}]`;
    await b.registerPush(first.token, pushToken);
    await r.onRadar(first, at(spot, 1));
    await r.onRadar(second, at(spot, 3));
    await r.ping(first, at(spot, 1));
    expect((await wave(first, second.publicId)).body).toEqual({ ok: true });
    expect(await matchRows(first.id, second.id)).toHaveLength(0);
    // The second person still sees the first (a like by them does not hide them).
    expect(Object.keys((await r.seen(second)).bands)).toContain(first.publicId);
    const answer = await wave(second, first.publicId);
    // The answer never tells whether it matched.
    expect(answer.body).toEqual({ ok: true });
    const [match] = await matchRows(first.id, second.id);
    expect(match).toBeDefined();
    // A normal match: the conversation exists.
    await eventually(
      async () =>
        (await b.infra.admin`SELECT 1 FROM chat.conversations WHERE id = ${match?.id}`).length ===
          1 || null,
      WAIT_MS,
    );
    const push = await eventually(
      () => b.pushes.find((p) => p.token === pushToken) ?? null,
      WAIT_MS,
    );
    expect(push.title).toBe('You matched on Radar');
    expect(JSON.stringify(push)).not.toMatch(
      /near|close|metre|meter|\bkm\b|distance|location|around|band/i,
    );
    expect(
      await b.infra
        .admin`SELECT template FROM notifications.deliveries WHERE user_id = ${first.id}`,
    ).toEqual([{ template: 'match.radar' }]);
    // The match is shown for what it is on the radar list.
    const cards = (await r.seen(first)).cards;
    expect(cards.find((/** @type {any} */ c) => c.card.userId === second.publicId)?.relation).toBe(
      'matched',
    );
  }, 240_000);

  it('a wave at a person who liked you in the deck matches at once', async () => {
    const spot = 43;
    const viewer = await r.radarUser();
    const admirer = await r.radarUser();
    await r.onRadar(admirer, at(spot, 2));
    await r.onRadar(viewer, at(spot, 0));
    await b.infra
      .admin`INSERT INTO matching.swipes (swiper_id, target_id, direction, created_at, source)
      VALUES (${admirer.id}, ${viewer.id}, 1, now(), 'deck')`;
    // They liked the viewer and the viewer has not swiped: still on the viewer's Radar.
    expect(Object.keys((await r.seen(viewer)).bands)).toContain(admirer.publicId);
    expect((await wave(viewer, admirer.publicId)).body).toEqual({ ok: true });
    expect(await matchRows(viewer.id, admirer.id)).toHaveLength(1);
  }, 180_000);

  it('a restricted or switched-off waver is refused the same generic way as every other Radar call', async () => {
    const spot = 44;
    const viewer = await r.radarUser();
    const target = await r.radarUser();
    await r.onRadar(target, at(spot, 2));
    await r.onRadar(viewer, at(spot, 0));
    const admin = await (await b.createStaff('admin')).login();
    const restricted = await b.call('POST', '/v1/admin/restrictions', {
      token: admin,
      body: { userId: viewer.publicId, feature: 'radar', reason: 'SENTINEL' },
    });
    expect(restricted.status).toBe(201);
    const refused = await wave(viewer, target.publicId);
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('FEATURE_RESTRICTED');
    expect(await waveRows(viewer.id, target.id)).toHaveLength(0);
  }, 180_000);

  it('a person can wave at most RADAR_WAVES_PER_DAY times a day; the rest are dropped without a word', async () => {
    const spot = 45;
    const viewer = await r.radarUser();
    const targets = [];
    for (const cells of [1, 2, 3, 4, 5, 6]) {
      const t = await r.radarUser();
      await r.onRadar(t, at(spot, cells));
      targets.push(t);
    }
    await r.onRadar(viewer, at(spot, 0));
    for (const t of targets) {
      const answer = await wave(viewer, t.publicId);
      expect(answer).toEqual({ status: 200, body: { ok: true } });
    }
    const rows = await b.infra.admin`SELECT target_id FROM matching.swipes
      WHERE swiper_id = ${viewer.id} AND source = 'radar'`;
    expect(rows).toHaveLength(4);
  }, 240_000);

  it('the hourly and daily budgets, and one wave per person per week, are enforced in the live store', async () => {
    const live = createLiveStore(r.redis);
    const user = randomUUID();
    const other = randomUUID();
    expect(await live.takeWaveBudget(user, 2, 5)).toBe(true);
    expect(await live.takeWaveBudget(user, 2, 5)).toBe(true);
    expect(await live.takeWaveBudget(user, 2, 5)).toBe(false);
    const user2 = randomUUID();
    for (let i = 0; i < 3; i += 1) expect(await live.takeWaveBudget(user2, 10, 3)).toBe(i < 3);
    expect(await live.takeWaveBudget(user2, 10, 3)).toBe(false);
    expect(await live.claimWave(user, other, 7 * 86_400_000)).toBe(true);
    expect(await live.claimWave(user, other, 7 * 86_400_000)).toBe(false);
    expect(await r.redis.pttl(`radar:w:${user}:${other}`)).toBeGreaterThan(6 * 86_400_000);
    expect(await live.claimWave(other, user, 7 * 86_400_000)).toBe(true);
  });
});
