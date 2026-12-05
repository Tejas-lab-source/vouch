// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend, WAIT_MS } from '../phase10/harness.js';

const KIND = {
  impression: 1,
  profile_open: 2,
  photos_viewed_3plus: 3,
  like: 4,
  pass: 5,
  match: 6,
  unmatch: 7,
  block: 8,
  both_replied: 9,
  ten_messages: 10,
};

/**
 * Phase 16, Stage 3: the interaction log (ADRs 0054–0056). Every kind is written from its own
 * event, buckets only, never reports; signals are checked against the cards served; the kill
 * switch stops writing; erasure and export cover the log.
 */
describe('interaction tracking (Phase 16, Stage 3)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;

  beforeAll(async () => {
    b = await startBackend();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** Rows between two internal ids (either direction), by kind name. @param {string} x @param {string} y */
  const rows = async (x, y) =>
    b.infra
      .admin`SELECT user_id, target_id, kind, dwell, position, deck_build_id FROM discovery.interactions
      WHERE (user_id = ${x} AND target_id = ${y}) OR (user_id = ${y} AND target_id = ${x})
      ORDER BY created_at, kind`;
  /** @param {string} x @param {string} y @param {number} kind */
  const count = async (x, y, kind) => (await rows(x, y)).filter((r) => r.kind === kind).length;

  /** @param {any} viewer @param {any} target */
  const serve = (viewer, target) =>
    b.app.platform.redis.command.sadd(`discovery:served:${viewer.id}`, target.id);
  /** @param {any} viewer @param {any[]} signals @param {string} [key] */
  const signals = (viewer, signals, key = randomUUID()) =>
    b.call('POST', '/v1/discovery/signals', {
      token: viewer.token,
      body: { signals },
      headers: { 'idempotency-key': key },
    });

  /** @param {any} socket @param {string} conversationId @param {string} body */
  const send = (socket, conversationId, body) =>
    socket.emitWithAck('message.send', {
      conversationId,
      clientMsgId: randomUUID(),
      kind: 'text',
      body,
    });

  it('likes, matches, chat milestones, unmatches and blocks each write their rows, once', async () => {
    const [a, c] = [await b.signUp(), await b.signUp()];
    const conversationId = await b.match(a, c);
    await eventually(async () => (await count(a.id, c.id, KIND.match)) === 2 || null, WAIT_MS);
    // a liked c, c liked a: one like row each way, and one match row for each of the two.
    expect((await rows(a.id, c.id)).filter((r) => r.kind === KIND.like)).toHaveLength(2);
    expect(await count(a.id, c.id, KIND.match)).toBe(2);

    const [sa, sc] = [await b.socket(a.token), await b.socket(c.token)];
    expect((await send(sa, conversationId, 'hello there')).ok).toBe(true);
    // One-sided so far: no milestone.
    expect(await count(a.id, c.id, KIND.both_replied)).toBe(0);
    expect((await send(sc, conversationId, 'hi back')).ok).toBe(true);
    await eventually(
      async () => (await count(a.id, c.id, KIND.both_replied)) === 2 || null,
      WAIT_MS,
    );
    for (let i = 0; i < 8; i += 1) {
      expect((await send(i % 2 ? sc : sa, conversationId, `message ${i}`)).ok).toBe(true);
    }
    await eventually(
      async () => (await count(a.id, c.id, KIND.ten_messages)) === 2 || null,
      WAIT_MS,
    );
    // More messages do not repeat a milestone.
    expect((await send(sa, conversationId, 'one more')).ok).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(await count(a.id, c.id, KIND.both_replied)).toBe(2);
    expect(await count(a.id, c.id, KIND.ten_messages)).toBe(2);
    // Never the text: the log has no column that could hold it.
    const columns = await b.infra.admin`SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'discovery' AND table_name = 'interactions' ORDER BY column_name`;
    expect(columns.map((x) => x.column_name)).toEqual([
      'created_at',
      'deck_build_id',
      'dwell',
      'kind',
      'position',
      'slot',
      'target_id',
      'user_id',
    ]);
    sa.close();
    sc.close();

    const unmatched = await b.call('POST', `/v1/matches/${conversationId}/unmatch`, {
      token: a.token,
      body: {},
    });
    expect(unmatched.status).toBeLessThan(300);
    await eventually(async () => (await count(a.id, c.id, KIND.unmatch)) === 1 || null, WAIT_MS);
    const row = (await rows(a.id, c.id)).find((r) => r.kind === KIND.unmatch);
    expect(row?.user_id).toBe(a.id);

    await b.call('POST', '/v1/blocks', { token: c.token, body: { targetId: a.publicId } });
    await eventually(async () => (await count(a.id, c.id, KIND.block)) === 1 || null, WAIT_MS);
    // A block ends the match without a person unmatching: still exactly one unmatch row.
    expect(await count(a.id, c.id, KIND.unmatch)).toBe(1);
  }, 120_000);

  it('a report is never a taste signal: no row, whatever the report', async () => {
    const [a, c] = [await b.signUp(), await b.signUp()];
    const before = (await rows(a.id, c.id)).length;
    const report = await b.call('POST', '/v1/reports', {
      token: a.token,
      body: { targetId: c.publicId, context: 'profile', reason: 'spam' },
    });
    expect(report.status).toBe(201);
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect((await rows(a.id, c.id)).length).toBe(before);
    // And the table's kinds have no code for it.
    const [{ definition }] = await b.infra.admin`SELECT pg_get_constraintdef(oid) AS definition
      FROM pg_constraint WHERE conrelid = 'discovery.interactions'::regclass AND contype = 'c'
        AND pg_get_constraintdef(oid) LIKE '%kind%'`;
    expect(definition).toContain('1');
  }, 60_000);

  it('signals: only served cards, once a day, buckets only', async () => {
    const [a, c, d] = [await b.signUp(), await b.signUp(), await b.signUp()];
    await serve(a, c);
    const first = await signals(a, [
      { targetId: c.publicId, kind: 'profile_open', dwell: 3 },
      { targetId: c.publicId, kind: 'photos_viewed_3plus' },
      // d was never served to a.
      { targetId: d.publicId, kind: 'profile_open' },
    ]);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ accepted: 2 });
    await eventually(async () => (await rows(a.id, c.id)).length === 2 || null, WAIT_MS);
    const stored = await rows(a.id, c.id);
    expect(stored.map((r) => [r.kind, r.dwell]).sort()).toEqual([
      [KIND.profile_open, 3],
      [KIND.photos_viewed_3plus, null],
    ]);
    expect(await rows(a.id, d.id)).toHaveLength(0);
    // The same signal again, with a new idempotency key: dropped as a duplicate.
    const again = await signals(a, [{ targetId: c.publicId, kind: 'profile_open', dwell: 1 }]);
    expect(again.body).toEqual({ accepted: 0 });
    // The same request replayed (same key): the stored answer.
    const key = randomUUID();
    await serve(a, d);
    const one = await signals(a, [{ targetId: d.publicId, kind: 'profile_open' }], key);
    const replay = await signals(a, [{ targetId: d.publicId, kind: 'profile_open' }], key);
    expect(one.body).toEqual({ accepted: 1 });
    expect(replay.body).toEqual({ accepted: 1 });
    await eventually(
      async () => (await count(a.id, d.id, KIND.profile_open)) === 1 || null,
      WAIT_MS,
    );
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await count(a.id, d.id, KIND.profile_open)).toBe(1);
  }, 90_000);

  it('abuse: oversized batches, raw dwell, unknown kinds, yourself and strangers are refused or dropped', async () => {
    const [a, c] = [await b.signUp(), await b.signUp()];
    await serve(a, c);
    const many = Array.from({ length: 21 }, () => ({
      targetId: c.publicId,
      kind: 'profile_open',
    }));
    expect((await signals(a, many)).status).toBe(400);
    expect((await signals(a, [])).status).toBe(400);
    expect(
      (await signals(a, [{ targetId: c.publicId, kind: 'profile_open', dwell: 4200 }])).status,
    ).toBe(400);
    expect((await signals(a, [{ targetId: c.publicId, kind: 'like' }])).status).toBe(400);
    expect(
      (await signals(a, [{ targetId: c.publicId, kind: 'profile_open', extra: 1 }])).status,
    ).toBe(400);
    // Yourself, and someone who does not exist, are dropped (accepted 0), never stored.
    const self = await signals(a, [{ targetId: a.publicId, kind: 'profile_open' }]);
    expect(self.body).toEqual({ accepted: 0 });
    const ghost = await signals(a, [{ targetId: 'A'.repeat(22), kind: 'profile_open' }]);
    expect([200, 400]).toContain(ghost.status);
    if (ghost.status === 200) expect(ghost.body).toEqual({ accepted: 0 });
    const noSession = await b.call('POST', '/v1/discovery/signals', {
      body: { signals: [{ targetId: c.publicId, kind: 'profile_open' }] },
    });
    expect(noSession.status).toBe(401);
    expect(await rows(a.id, c.id)).toHaveLength(0);
  }, 60_000);

  it('the rate limit refuses a flood of batches', async () => {
    const [a, c] = [await b.signUp(), await b.signUp()];
    await serve(a, c);
    /** @type {number[]} */
    const statuses = [];
    for (let i = 0; i < 65; i += 1) {
      statuses.push((await signals(a, [{ targetId: c.publicId, kind: 'profile_open' }])).status);
    }
    expect(statuses.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(statuses.at(64)).toBe(429);
  }, 120_000);

  it('the kill switch: with recs.tracking off nothing is written and signals return accepted 0', async () => {
    const [a, c] = [await b.signUp(), await b.signUp()];
    await serve(a, c);
    await b.infra.admin`INSERT INTO platform.feature_flags (key, enabled)
      VALUES ('recs.tracking', false) ON CONFLICT (key) DO UPDATE SET enabled = false`;
    await b.app.platform.flags.invalidate();
    try {
      const config = await b.call('GET', '/v1/config', { token: a.token });
      expect(config.body.flags['recs.tracking']).toBe(false);
      const off = await signals(a, [{ targetId: c.publicId, kind: 'profile_open' }]);
      expect(off.body).toEqual({ accepted: 0 });
      await b.call('POST', '/v1/blocks', { token: a.token, body: { targetId: c.publicId } });
      await new Promise((resolve) => setTimeout(resolve, 1200));
      expect(await rows(a.id, c.id)).toHaveLength(0);
    } finally {
      await b.infra.admin`DELETE FROM platform.feature_flags WHERE key = 'recs.tracking'`;
      await b.app.platform.flags.invalidate();
    }
    const config = await b.call('GET', '/v1/config', { token: a.token });
    expect(config.body.flags['recs.tracking']).toBe(true);
  }, 60_000);

  it('the export lists a person’s own rows with public ids; erasure removes every row about them', async () => {
    const [a, c] = [await b.signUp(), await b.signUp()];
    await serve(a, c);
    await signals(a, [{ targetId: c.publicId, kind: 'profile_open', dwell: 2 }]);
    await eventually(async () => (await rows(a.id, c.id)).length === 1 || null, WAIT_MS);
    // c's own export has nothing about a (rows belong to who acted).
    const theirs = await b.call('GET', '/v1/me/export', { token: c.token });
    expect(theirs.body.data.discovery.interactions).toEqual([]);
    const mine = await b.call('GET', '/v1/me/export', { token: a.token });
    expect(mine.body.data.discovery.interactions).toEqual([
      expect.objectContaining({ kind: 'profile_open', userId: c.publicId, dwell: 2 }),
    ]);
    expect(mine.body.data.discovery.counts).toEqual({ profile_open: 1 });
    expect(JSON.stringify(mine.body)).not.toContain(c.id);

    const deleted = await b.call('DELETE', '/v1/me', { token: c.token });
    expect(deleted.status).toBeLessThan(300);
    // c was the target: the row about them goes too.
    await eventually(async () => (await rows(a.id, c.id)).length === 0 || null, WAIT_MS);
    const left = await b.infra.admin`SELECT count(*)::int AS n FROM discovery.interactions
      WHERE user_id = ${c.id} OR target_id = ${c.id}`;
    expect(left[0]?.n).toBe(0);
  }, 90_000);

  it('real deck serving writes impressions with the build id and positions', async () => {
    const [a, c] = [await b.signUp(), await b.signUp()];
    for (const [i, user] of [a, c].entries()) await b.completeProfile(user, { gender: i % 2 });
    const redis = b.app.platform.redis.command;
    // The first request queues the build; poll until a page is served.
    /** @type {any[]} */
    let cards = [];
    await eventually(async () => {
      const res = await b.call('GET', '/v1/deck', { token: a.token });
      cards = res.body?.cards ?? [];
      return cards.length > 0 || null;
    }, WAIT_MS);
    expect(await redis.exists(`discovery:deckbuild:${a.id}`)).toBe(1);
    await eventually(
      async () =>
        (
          await b.infra.admin`SELECT 1 FROM discovery.interactions
            WHERE user_id = ${a.id} AND kind = 1`
        ).length > 0 || null,
      WAIT_MS,
    );
    const impressions = await b.infra
      .admin`SELECT position, deck_build_id FROM discovery.interactions
      WHERE user_id = ${a.id} AND kind = 1 ORDER BY position`;
    expect(impressions.length).toBe(cards.length);
    for (const row of impressions) {
      expect(row.deck_build_id).toMatch(/^[0-9a-f-]{36}$/);
      expect(row.position).toBeGreaterThanOrEqual(0);
    }
  }, 90_000);
});
