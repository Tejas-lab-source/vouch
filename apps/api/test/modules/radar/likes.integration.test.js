// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend, WAIT_MS } from '../phase10/harness.js';
import { at, radarHelpers, RADAR_TEST_SECRETS } from './helpers.js';

/**
 * Phase 29, Stage D (ADR 0136): Like/Pass from Radar and Incoming Likes. Covers: a swipe counts
 * only for someone the latest search showed (or an unanswered Radar liker), likes persist and are
 * listed to the person liked, a like back makes exactly one match, retries are idempotent, a
 * passed person does not come back, blocked and ineligible likers are hidden, the list shows no
 * time or place and its cursor is sealed, and Radar passes are kept 180 days.
 */
describe('radar likes (Phase 29, Stage D)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof radarHelpers>} */
  let r;
  /** @type {string} */
  let admin;

  beforeAll(async () => {
    b = await startBackend({
      ...RADAR_TEST_SECRETS,
      RADAR_ENABLED: 'true',
      RADAR_PING_MIN_SECONDS: '0',
      RADAR_OFFSET_M: '0',
      RADAR_NEARBY_PER_MINUTE: '100',
    });
    r = radarHelpers(b);
    admin = await (await b.createStaff('admin')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {{ token: string }} user */
  const search = (user) => b.call('POST', '/v1/radar/search', { token: user.token, body: {} });
  /**
   * @param {{ token: string }} user @param {{ publicId: string }} target
   * @param {'like' | 'pass'} direction
   */
  const swipe = (user, target, direction, swipeId = b.app.platform.newId()) =>
    b.call('POST', '/v1/radar/swipes', {
      token: user.token,
      body: { swipeId, targetId: target.publicId, direction },
    });
  /** @param {{ token: string }} user */
  const likes = (user, query = '') =>
    b.call('GET', `/v1/me/radar/likes${query}`, { token: user.token });
  /** @param {{ token: string }} user */
  const likerIds = async (user) => {
    const res = await likes(user);
    expect(res.status).toBe(200);
    return res.body.items.map((/** @type {any} */ i) => i.card.userId);
  };
  /** @param {string} swiper @param {string} target */
  const swipeRow = async (swiper, target) =>
    (
      await b.infra.admin`SELECT direction, source FROM matching.swipes
        WHERE swiper_id = ${swiper} AND target_id = ${target}`
    )[0] ?? null;
  /** @param {string} x @param {string} y */
  const matchCount = async (x, y) =>
    (
      await b.infra.admin`SELECT 1 FROM matching.matches
        WHERE (user_low = ${x} AND user_high = ${y}) OR (user_low = ${y} AND user_high = ${x})`
    ).length;
  /** Users on Radar at one spot. @param {number} spot @param {number} n */
  async function group(spot, n) {
    const users = [];
    for (let i = 0; i < n; i += 1) {
      const u = await r.radarUser();
      await r.onRadar(u, at(spot, 0));
      users.push(u);
    }
    return users;
  }

  it('a swipe counts only for someone the latest search showed; anything else writes nothing', async () => {
    const [viewer, shown] = await group(50, 2);
    const elsewhere = await r.radarUser();
    await r.onRadar(elsewhere, at(51, 0));
    // No search yet: nothing counts.
    expect((await swipe(viewer, shown, 'like')).body).toEqual({ matched: false, matchId: null });
    expect(await swipeRow(viewer.id, shown.id)).toBeNull();
    const res = await search(viewer);
    expect(res.body.cards.map((/** @type {any} */ c) => c.card.userId)).toContain(shown.publicId);
    // Someone the search did not show: the same answer, nothing written.
    expect((await swipe(viewer, elsewhere, 'like')).body).toEqual({
      matched: false,
      matchId: null,
    });
    expect(await swipeRow(viewer.id, elsewhere.id)).toBeNull();
    // Someone it showed: a Radar like, stored.
    expect((await swipe(viewer, shown, 'like')).body).toEqual({ matched: false, matchId: null });
    expect(await swipeRow(viewer.id, shown.id)).toEqual({ direction: 1, source: 'radar' });
  }, 120_000);

  it('likes persist and are listed to the person liked (no time or place); a like back makes exactly one match; retries are idempotent', async () => {
    const [liker, liked] = await group(52, 2);
    await search(liker);
    const swipeId = b.app.platform.newId();
    const first = await swipe(liker, liked, 'like', swipeId);
    expect(first.body).toEqual({ matched: false, matchId: null });
    // A retry with the same swipeId replays the answer; nothing is written twice.
    expect((await swipe(liker, liked, 'like', swipeId)).body).toEqual(first.body);
    // The liked person turns Radar off: the like is still there.
    await b.call('DELETE', '/v1/radar/presence', { token: liked.token });
    const list = await likes(liked);
    expect(list.status).toBe(200);
    expect(list.body.items.map((/** @type {any} */ i) => i.card.userId)).toEqual([liker.publicId]);
    expect(JSON.stringify(list.body)).not.toMatch(
      /"(likedAt|createdAt|at|time|band|angle|distance\w*|lat|lng|cell|place|area)"/,
    );
    // Like back from the list (not from a search): one match.
    const back = await swipe(liked, liker, 'like');
    expect(back.body.matched).toBe(true);
    expect(back.body.matchId).toEqual(expect.any(String));
    expect(await matchCount(liker.id, liked.id)).toBe(1);
    // Answered: no longer listed. More likes never make a second match.
    expect(await likerIds(liked)).toEqual([]);
    // The like is answered, so another like is not allowed any more: the plain answer.
    const again = await swipe(liked, liker, 'like');
    expect(again.body).toEqual({ matched: false, matchId: null });
    expect(await matchCount(liker.id, liked.id)).toBe(1);
  }, 120_000);

  it('a passed person does not come back in searches, and a pass answers a like without a match', async () => {
    const [viewer, passed, other] = await group(53, 3);
    await search(viewer);
    expect((await swipe(viewer, passed, 'pass')).body).toEqual({ matched: false, matchId: null });
    expect(await swipeRow(viewer.id, passed.id)).toEqual({ direction: 0, source: 'radar' });
    const ids = (await search(viewer)).body.cards.map((/** @type {any} */ c) => c.card.userId);
    expect(ids).not.toContain(passed.publicId);
    expect(ids).toContain(other.publicId);
    // The passed person liked the viewer earlier? A pass first means a later like changes nothing.
    await search(passed);
    expect((await swipe(passed, viewer, 'like')).body.matched).toBe(false);
    expect(await matchCount(viewer.id, passed.id)).toBe(0);
    // Answering a like with Pass removes it from the list, with no match.
    await search(other);
    await swipe(other, viewer, 'like');
    expect(await likerIds(viewer)).toContain(other.publicId);
    expect((await swipe(viewer, other, 'pass')).body.matched).toBe(false);
    expect(await likerIds(viewer)).not.toContain(other.publicId);
    expect(await matchCount(viewer.id, other.id)).toBe(0);
  }, 120_000);

  it('blocked, banned and Radar-restricted likers are hidden from Incoming Likes, and cannot be liked back', async () => {
    const [target, plain, blockedByTarget, blocker, banned, restricted] = await group(54, 6);
    for (const liker of [plain, blockedByTarget, blocker, banned, restricted]) {
      await search(liker);
      await swipe(liker, target, 'like');
    }
    expect((await likerIds(target)).sort()).toEqual(
      [plain, blockedByTarget, blocker, banned, restricted].map((u) => u.publicId).sort(),
    );
    await b.call('POST', '/v1/blocks', {
      token: target.token,
      body: { targetId: blockedByTarget.publicId },
    });
    await b.call('POST', '/v1/blocks', {
      token: blocker.token,
      body: { targetId: target.publicId },
    });
    await b.call('POST', '/v1/admin/bans', {
      token: admin,
      body: { userId: banned.publicId, reason: 'test' },
    });
    await b.call('POST', '/v1/admin/restrictions', {
      token: admin,
      body: { userId: restricted.publicId, feature: 'radar', reason: 'test' },
    });
    await eventually(async () => {
      const ids = await likerIds(target);
      return ids.length === 1 && ids[0] === plain.publicId;
    }, WAIT_MS);
    // A like back to a blocked pair gives the plain answer and makes no match.
    expect((await swipe(target, blocker, 'like')).body).toEqual({ matched: false, matchId: null });
    expect(await matchCount(target.id, blocker.id)).toBe(0);
  }, 180_000);

  it('Incoming Likes pages newest first with a sealed cursor that shows no time or id', async () => {
    const [target, first, second, third] = await group(55, 4);
    for (const liker of [first, second, third]) {
      await search(liker);
      await swipe(liker, target, 'like');
    }
    const p1 = await likes(target, '?limit=2');
    expect(p1.body.items.map((/** @type {any} */ i) => i.card.userId)).toEqual([
      third.publicId,
      second.publicId,
    ]);
    const cursor = /** @type {string} */ (p1.body.nextCursor);
    expect(cursor).toEqual(expect.any(String));
    const opened = Buffer.from(cursor, 'base64url').toString('latin1');
    expect(opened).not.toMatch(/20\d\d-\d\d-\d\d/);
    expect(opened).not.toContain(first.id);
    expect(opened).not.toContain(second.id);
    const p2 = await likes(target, `?limit=2&cursor=${cursor}`);
    expect(p2.body).toEqual({
      items: [{ card: expect.objectContaining({ userId: first.publicId }) }],
      nextCursor: null,
    });
    // Someone else's cursor (or a forged one) opens nothing: the first page again.
    const stranger = (await group(55, 1))[0];
    const foreign = await likes(/** @type {any} */ (stranger), `?limit=2&cursor=${cursor}`);
    expect(foreign.body).toEqual({ items: [], nextCursor: null });
  }, 120_000);

  it('Radar passes are kept 180 days; deck passes 30 days; likes are kept', async () => {
    const [a, x, y, z] = await group(56, 4);
    const insert = async (
      /** @type {string} */ target,
      /** @type {number} */ direction,
      /** @type {string} */ source,
      /** @type {string} */ age,
    ) => {
      await b.infra
        .admin`INSERT INTO matching.swipes (swiper_id, target_id, direction, source, created_at)
        VALUES (${a.id}, ${target}, ${direction}, ${source}, now() - ${age}::interval)`;
    };
    await insert(x.id, 0, 'radar', '31 days');
    await insert(y.id, 0, 'radar', '181 days');
    await insert(z.id, 0, 'deck', '31 days');
    const tick = b.app.boot.jobs.find(
      (/** @type {any} */ j) => j.name === 'matching.retentionTick',
    );
    expect(await tick.handler({ data: {} })).toEqual({ queued: 16 });
    await eventually(async () => {
      const rows = await b.infra
        .admin`SELECT target_id FROM matching.swipes WHERE swiper_id = ${a.id}`;
      return rows.length === 1;
    }, WAIT_MS);
    expect(await swipeRow(a.id, x.id)).toEqual({ direction: 0, source: 'radar' });
    expect(await swipeRow(a.id, y.id)).toBeNull();
    expect(await swipeRow(a.id, z.id)).toBeNull();
  }, 120_000);
});
