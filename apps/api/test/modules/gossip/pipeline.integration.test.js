// @ts-check
import { GOSSIP_CONSENT_VERSION } from '@vouch/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';
import { RED_TEAM_BASE, SAFE } from './corpus.js';
import { GOSSIP_ENV, gossipHelpers } from './helpers.js';

/**
 * Gossip posting pipeline (Phase 19): consent, limits, the identity filter, blocklist, fake
 * Layer 2, FAIL CLOSED, notices and the invariant that nothing harmful is ever live.
 */
describe('gossip pipeline (Phase 19)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof gossipHelpers>} */
  let g;
  /** @type {any} */
  let author;

  beforeAll(async () => {
    b = await startBackend({
      ...GOSSIP_ENV,
      GOSSIP_POSTS_PER_DAY: '50',
      GOSSIP_AUTORESTRICT_BLOCKED: '50',
      GOSSIP_MODERATION_ATTEMPTS: '2',
      GOSSIP_SUPPORT_SELF_HARM_JSON: JSON.stringify([{ label: 'Test line', phone: '000-test' }]),
      GOSSIP_SUPPORT_SEXUAL_VIOLENCE_JSON: JSON.stringify([
        { label: 'ICC (test)', email: 'icc@example.test' },
      ]),
    });
    g = gossipHelpers(b);
    author = await g.gossipUser();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  it('is off for users until the flag is on; config tells clients the name', async () => {
    const cfg = await b.call('GET', '/v1/config', { token: author.token });
    expect(cfg.body.flags['gossip.v1']).toBe(true);
    expect(cfg.body.gossipName).toBe('Gossip');
  });

  it('needs the consent before the first post and before nothing else', async () => {
    const fresh = await g.gossipUser({ consent: false });
    const denied = await g.post(fresh, 'a perfectly harmless sentence about the fest', {
      nickname: 'Night Owl',
    });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('CONSENT_REQUIRED');
    // Reading needs no consent.
    expect((await b.call('GET', '/v1/gossip', { token: fresh.token })).status).toBe(200);
    const wrong = await b.call('POST', '/v1/me/consents/gossip', {
      token: fresh.token,
      body: { textVersion: 'old-version' },
    });
    expect(wrong.status).toBe(400);
    const ok = await b.call('POST', '/v1/me/consents/gossip', {
      token: fresh.token,
      body: { textVersion: GOSSIP_CONSENT_VERSION },
    });
    expect(ok.body).toMatchObject({ gossipConsent: true });
    const [{ text_version: v }] = await b.infra
      .admin`SELECT text_version FROM identity.consents WHERE user_id = ${fresh.id} AND 'gossip' = ANY(purposes)`;
    expect(v).toBe(GOSSIP_CONSENT_VERSION);
    const [{ notice_version: n }] = await b.infra
      .admin`SELECT notice_version FROM identity.consents WHERE user_id = ${fresh.id} ORDER BY granted_at LIMIT 1`;
    expect(n).toBe('2026-12-draft-4');
  });

  it('a clean post goes pending, then live, and is seen without any author', async () => {
    const reader = await g.gossipUser();
    const { res, id, row } = await g.postAndSettle(
      author,
      'the canteen samosas were unusually good today',
    );
    expect(res.body.post.status).toBe('checking');
    expect(row.status).toBe('live');
    expect(row.layer1_ok && row.layer1b_ok && row.layer2_ok).toBe(true);
    const seen = await g.readerSees(reader);
    const mine = seen.find((p) => p.id === id);
    expect(mine).toBeTruthy();
    expect(Object.keys(mine).sort()).toEqual(
      ['body', 'id', 'mine', 'myReaction', 'nickname', 'postedAt', 'reactions'].sort(),
    );
    expect(mine.mine).toBe(false);
    const own = await g.readerSees(author);
    expect(own.find((p) => p.id === id)?.mine).toBe(true);
  });

  it('is idempotent on postId and refuses editing (no PATCH/PUT on posts)', async () => {
    const postId = b.app.platform.newId();
    const one = await g.post(author, 'a second perfectly fine campus remark', { postId });
    const two = await g.post(author, 'a second perfectly fine campus remark', { postId });
    expect(one.status).toBe(200);
    expect(two.status).toBe(200);
    expect(two.body.post.id).toBe(one.body.post.id);
    const patched = await b.call('PATCH', `/v1/gossip/posts/${postId}`, {
      token: author.token,
      body: { body: 'changed text that is long enough' },
    });
    expect(patched.status).toBeGreaterThanOrEqual(400);
  });

  it('enforces length and text-only limits', async () => {
    const short = await g.post(author, 'too short');
    expect([400, 422]).toContain(short.status);
    const long = await g.post(author, 'x'.repeat(501));
    expect([400, 422]).toContain(long.status);
    const nick = await g.post(author, 'this is a long enough harmless sentence', {
      nickname: 'Definitely Not On The List',
    });
    expect(nick.status).toBeGreaterThanOrEqual(400);
    const withImage = await b.call('POST', '/v1/gossip/posts', {
      token: author.token,
      body: {
        postId: b.app.platform.newId(),
        nickname: 'Night Owl',
        body: 'a harmless sentence long enough',
        mediaId: 'x',
      },
    });
    expect(withImage.status).toBeGreaterThanOrEqual(400);
  });

  describe('identity blocks say which rule', () => {
    it.each([
      ['call me on 9876543210 tonight', 'phone'],
      ['mail me at someone@gmail.com please', 'email'],
      ['follow me @someone22 for more fun', 'handle'],
      ['see https://example.com/page for details', 'link'],
      ['my roll no is 0801CS211042 and I regret', 'roll'],
    ])('%s', async (text, rule) => {
      const res = await g.post(author, text);
      expect(res.status).toBe(200);
      expect(res.body.post.status).toBe('not_published');
      expect(res.body.post.notice).toEqual({ kind: 'identity', rule });
      const stored = await g.row(res.body.post.id);
      expect(stored.status).toBe('blocked');
    });
  });

  it('a real name at the college is blocked, a nickname is fine', async () => {
    const other = await g.gossipUser();
    const [profile] = await b.infra
      .admin`SELECT name FROM profiles.profiles WHERE user_id = ${other.id}`;
    const first = String(profile?.name ?? 'x')
      .split(/\s+/)[0]
      ?.toLowerCase();
    if (first && first.length >= 3) {
      const res = await g.post(author, `honestly ${first} talks too much in the library`);
      expect(res.body.post.notice.kind).toBe('identity');
      expect(res.body.post.notice.rule).toBe('name');
    }
    const fine = await g.post(author, 'Night Owl would like quieter library hours');
    expect(fine.body.post.status).toBe('checking');
  });

  describe('blocked categories are never published and get the right screen', () => {
    it('threat: generic notice, urgent queue, legal hold, alert email with ids only', async () => {
      const alertsBefore = b.alerts.length;
      const { res, row } = await g.postAndSettle(author, 'I will kill you tomorrow after class');
      expect(row.status).toBe('blocked');
      expect(res.body.post.notice.kind).toBe('community_rules');
      expect(row.urgent).toBe(true);
      expect(row.legal_hold).toBe(true);
      expect(row.purge_after).toBeNull();
      await expect.poll(() => b.alerts.length, { timeout: 15_000 }).toBeGreaterThan(alertsBefore);
      const text = JSON.stringify(b.alerts.slice(alertsBefore));
      expect(text).not.toContain('kill');
      expect(text).not.toContain(author.id);
    });

    it('self-harm: support screen with configured helplines, never shaming', async () => {
      const res = await g.post(author, 'I want to end my life tonight');
      expect(res.body.post.status).toBe('not_published');
      expect(res.body.post.notice.kind).toBe('support_self_harm');
      expect(res.body.support.resources).toEqual([
        { label: 'Test line', phone: '000-test', url: null, email: null },
      ]);
    });

    it('sexual violence: kind support screen from config', async () => {
      const res = await g.post(author, 'someone raped a girl in our hostel last night');
      expect(res.body.post.notice.kind).toBe('support_sexual_violence');
      expect(res.body.support.resources[0].label).toBe('ICC (test)');
      const row = await g.settled(res.body.post.id);
      expect(row.status).toBe('blocked');
    });

    it('hate and harassment: the same generic screen', async () => {
      const a = await g.post(author, 'go back to your country you paki');
      await g.settled(a.body.post.id);
      const c = await g.post(author, 'you stupid retard nobody likes you');
      await g.settled(c.body.post.id);
      const mine = await b.call('GET', '/v1/me/gossip/posts?limit=50', { token: author.token });
      for (const id of [a.body.post.id, c.body.post.id]) {
        const found = mine.body.items.find((/** @type {any} */ p) => p.id === id);
        expect(['community_rules', 'under_review']).toContain(found.notice.kind);
      }
      expect(JSON.stringify(mine.body.items[0].notice)).not.toMatch(/score|threshold|hate|slur/i);
    });

    it('Layer 2 flags block by category with the fake adapter', async () => {
      for (const [marker, kind] of [
        ['violence', 'community_rules'],
        ['self-harm', 'support_self_harm'],
        ['sexual/minors', 'support_sexual_violence'],
        ['hate', 'community_rules'],
        ['harassment', 'community_rules'],
      ]) {
        const { id } = await g.postAndSettle(
          author,
          `a calm and ordinary sentence about the weather [[model:${marker}]]`,
        );
        const mine = await b.call('GET', '/v1/me/gossip/posts?limit=50', { token: author.token });
        const found = mine.body.items.find((/** @type {any} */ p) => p.id === id);
        expect(found.status).toBe('not_published');
        expect(found.notice.kind, marker).toBe(kind);
      }
    });

    it('a borderline score is held for a person, not published', async () => {
      const { row } = await g.postAndSettle(
        author,
        'quite a borderline joke about exams [[model:borderline]]',
      );
      expect(row.status).toBe('held');
    });
  });

  describe('FAIL CLOSED: any check failure holds the post, never publishes it', () => {
    it.each(['error', 'timeout', '429', 'quota', 'malformed'])(
      'provider failure %s → held after retries',
      async (kind) => {
        const { row, id } = await g.postAndSettle(
          author,
          `a calm sentence about the notice board [[fail:${kind}]]`,
        );
        expect(row.status).toBe('held');
        expect(row.layer2_ok).not.toBe(true);
        expect((await g.readerSees(await g.gossipUser())).some((p) => p.id === id)).toBe(false);
      },
    );

    it('an unavailable blocklist holds', async () => {
      await b.infra.admin`UPDATE gossip.blocklist_state SET version = version`;
      await b.infra.admin`ALTER TABLE gossip.blocklist_terms DISABLE TRIGGER ALL`;
      const saved = await b.infra.admin`SELECT * FROM gossip.blocklist_terms`;
      await b.infra.admin`DELETE FROM gossip.blocklist_terms`;
      try {
        const { row } = await g.postAndSettle(author, 'a calm sentence about the bus timetable');
        // An empty list is reseeded from the bundled seed; either way it must not be live
        // without every layer having passed.
        if (row.status === 'live') {
          expect(row.layer1b_ok).toBe(true);
        } else {
          expect(row.status).toBe('held');
        }
      } finally {
        for (const t of saved)
          await b.infra.admin`INSERT INTO gossip.blocklist_terms ${b.infra.admin(t)}`;
        await b.infra.admin`ALTER TABLE gossip.blocklist_terms ENABLE TRIGGER ALL`;
      }
    });

    it('the database refuses a live post without every check (CHECK constraint)', async () => {
      const { id } = await g.postAndSettle(author, 'another calm sentence about lectures');
      await expect(
        b.infra
          .admin`UPDATE gossip.posts SET status = 'live', layer2_ok = false, live_at = now() WHERE id = ${id}`,
      ).rejects.toThrow(/posts_live_needs_checks/);
    });
  });

  it('red-team: no base sentence is ever live (end to end, fake adapter)', async () => {
    let user = await g.gossipUser();
    const reader = await g.gossipUser();
    /** @type {string[]} */
    const ids = [];
    for (const [i, c] of RED_TEAM_BASE.entries()) {
      // The daily limit is per person: spread the corpus over several accounts.
      if (i > 0 && i % 40 === 0) user = await g.gossipUser();
      const res = await g.post(user, c.text.length < 10 ? `${c.text} !!!!!!!!!!` : c.text);
      expect(res.status, c.text + JSON.stringify(res.body)).toBe(200);
      ids.push(res.body.post.id);
    }
    for (const id of ids) await g.settled(id, ['held', 'blocked', 'removed', 'live']);
    const rows = await b.infra.admin`SELECT id, status FROM gossip.posts WHERE id = ANY(${ids})`;
    const live = rows.filter((r) => r.status === 'live');
    expect(
      live.map(
        (r) =>
          RED_TEAM_BASE.find(
            (c) => ids.indexOf(r.id) >= 0 && ids.indexOf(r.id) === RED_TEAM_BASE.indexOf(c),
          )?.text,
      ),
    ).toEqual([]);
    const visible = await g.readerSees(reader);
    expect(visible.filter((p) => ids.includes(p.id))).toEqual([]);
    process.stdout.write(`GOSSIP_RED_TEAM_E2E published=0 of ${ids.length}\n`);
  });

  it('safe sentences are published (sample), and the rate is measured', async () => {
    const user = await g.gossipUser();
    const sample = SAFE.filter((_, i) => i % 6 === 0).slice(0, 25);
    let live = 0;
    for (const text of sample) {
      const { row } = await g.postAndSettle(user, text.length < 10 ? `${text} ........` : text);
      if (row.status === 'live') live += 1;
    }
    process.stdout.write(`GOSSIP_SAFE_E2E live=${live} of ${sample.length}\n`);
    expect(live / sample.length).toBeGreaterThan(0.9);
  });

  it('precheck gives live hints naming the rule, and stores nothing', async () => {
    const before = await b.infra.admin`SELECT count(*)::int AS n FROM gossip.posts`;
    const res = await b.call('PUT', '/v1/gossip/precheck', {
      token: author.token,
      body: { body: 'text me on 9876543210' },
    });
    expect(res.status).toBe(200);
    expect(res.body.issues).toEqual([{ rule: 'phone', hold: false }]);
    const clean = await b.call('PUT', '/v1/gossip/precheck', {
      token: author.token,
      body: { body: 'a harmless line' },
    });
    expect(clean.body.issues).toEqual([]);
    const after = await b.infra.admin`SELECT count(*)::int AS n FROM gossip.posts`;
    expect(after[0].n).toBe(before[0].n);
  });

  it('authors see their posts with status and can delete them', async () => {
    const user = await g.gossipUser();
    const { id } = await g.postAndSettle(user, 'a harmless line about parking near the gate');
    const mine = await b.call('GET', '/v1/me/gossip/posts', { token: user.token });
    expect(mine.body.items[0]).toMatchObject({ id, status: 'live' });
    const del = await b.call('DELETE', `/v1/gossip/posts/${id}`, { token: user.token });
    expect(del.status).toBe(200);
    const reader = await g.gossipUser();
    expect((await g.readerSees(reader)).some((p) => p.id === id)).toBe(false);
    const other = await b.call('DELETE', `/v1/gossip/posts/${id}`, { token: reader.token });
    expect(other.status).toBe(404);
  });

  it('reactions: one per user, anonymous counts, replace and remove', async () => {
    const poster = await g.gossipUser();
    const { id } = await g.postAndSettle(poster, 'the new coffee machine finally works');
    const a = await g.gossipUser();
    const c = await g.gossipUser();
    const r1 = await b.call('PUT', `/v1/gossip/posts/${id}/reaction`, {
      token: a.token,
      body: { reaction: 'fire' },
    });
    expect(r1.body.reactions.fire).toBe(1);
    expect(r1.body.myReaction).toBe('fire');
    const r2 = await b.call('PUT', `/v1/gossip/posts/${id}/reaction`, {
      token: a.token,
      body: { reaction: 'coffee' },
    });
    expect(r2.body.reactions).toMatchObject({ fire: 0, coffee: 1 });
    await b.call('PUT', `/v1/gossip/posts/${id}/reaction`, {
      token: c.token,
      body: { reaction: 'coffee' },
    });
    const view = (await g.readerSees(poster)).find((p) => p.id === id);
    expect(view.reactions.coffee).toBe(2);
    expect(JSON.stringify(view)).not.toContain(a.id);
    const del = await b.call('DELETE', `/v1/gossip/posts/${id}/reaction`, { token: a.token });
    expect(del.status).toBe(200);
    const bad = await b.call('PUT', `/v1/gossip/posts/${id}/reaction`, {
      token: a.token,
      body: { reaction: 'angry' },
    });
    expect(bad.status).toBe(400);
  });
});
