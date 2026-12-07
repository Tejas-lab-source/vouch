// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';
import { GOSSIP_ENV, gossipHelpers } from './helpers.js';

/**
 * Phase 19: no post text and no author id in any log line (every level), no echo of what was
 * sent in an error, and a text-moderation outage never publishes (same approach as Radar).
 */
describe('gossip routes never log or echo post text or authors (Phase 19)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof gossipHelpers>} */
  let g;
  /** @type {string[]} */
  const logLines = [];

  beforeAll(async () => {
    b = await startBackend(
      { ...GOSSIP_ENV, GOSSIP_MODERATION_ATTEMPTS: '1' },
      { logStream: { write: (line) => void logLines.push(line) } },
    );
    g = gossipHelpers(b);
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  const SECRET_TEXTS = [
    'ZEBRATEXTONE the quiet library corner smells of old books',
    'ZEBRATEXTTWO I will kill you tomorrow after class',
    'ZEBRATEXTTHREE call me on 9876543210 any time',
    'ZEBRATEXTFOUR a borderline joke about finals [[model:borderline]]',
    'ZEBRATEXTFIVE provider down for this one [[fail:error]]',
  ];

  it('create, precheck, validation errors, reports, admin reveal: nothing sensitive in any log line', async () => {
    const author = await g.gossipUser();
    const reader = await g.gossipUser();
    const admin = await (await b.createStaff('admin')).login();
    /** @type {string[]} */
    const ids = [];
    for (const text of SECRET_TEXTS) {
      const res = await g.post(author, text);
      expect(res.status).toBe(200);
      ids.push(res.body.post.id);
    }
    for (const id of ids) await g.settled(id, ['live', 'held', 'blocked', 'removed']);
    // Wrong shapes: refused without echoing a value.
    const bad = await b.call('POST', '/v1/gossip/posts', {
      token: author.token,
      body: { postId: 'ZEBRABADID', nickname: 'ZEBRANICK', body: 7, extraZEBRAFIELD: 'ZEBRAEXTRA' },
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details).toBeUndefined();
    expect(JSON.stringify(bad.body)).not.toContain('ZEBRA');
    const pre = await b.call('PUT', '/v1/gossip/precheck', {
      token: author.token,
      body: { body: SECRET_TEXTS[2] },
    });
    expect(pre.status).toBe(200);
    const live = (await g.readerSees(reader))[0];
    if (live) {
      await b.call('POST', `/v1/gossip/posts/${live.id}/report`, {
        token: reader.token,
        body: { reason: 'other' },
      });
    }
    const revealed = await b.call('POST', `/v1/admin/gossip/posts/${ids[0]}/author`, {
      token: admin,
      body: { reason: 'privacy test of the audited reveal' },
    });
    expect(revealed.status).toBe(200);
    await new Promise((r) => setTimeout(r, 1500));

    const logged = logLines.join('');
    expect(logged.length).toBeGreaterThan(0);
    expect(logged).not.toContain('ZEBRA');
    expect(logged).not.toContain('9876543210');
    for (const id of [author.id, author.publicId]) {
      // Other modules log their own user ids (deck builds); Gossip lines must carry none.
      const line = logLines.find((l) => l.includes(id) && /gossip/i.test(l));
      expect(line ?? null, 'a log line carries an author id').toBeNull();
    }
    expect(logged).not.toContain('/v1/gossip/posts');
    expect(logged).not.toContain('/v1/gossip/precheck');
  }, 120_000);

  it('a provider outage holds the post, shows "under review" and keeps it out of every read', async () => {
    const author = await g.gossipUser();
    const reader = await g.gossipUser();
    const { id, row } = await g.postAndSettle(
      author,
      'an ordinary line when the provider is down [[fail:timeout]]',
    );
    expect(row.status).toBe('held');
    const mine = await b.call('GET', '/v1/me/gossip/posts', { token: author.token });
    expect(mine.body.items.find((/** @type {any} */ p) => p.id === id)).toMatchObject({
      status: 'under_review',
      notice: { kind: 'under_review', rule: null },
    });
    expect((await g.readerSees(reader)).some((p) => p.id === id)).toBe(false);
    const feed = await b.call('GET', '/v1/feed', { token: reader.token });
    expect((feed.body.gossip ?? []).some((/** @type {any} */ p) => p.id === id)).toBe(false);
  });
});
