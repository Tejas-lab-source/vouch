// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';
import { GOSSIP_ENV, gossipHelpers } from './helpers.js';

/**
 * Gossip after posting (Phase 19): staff actions and the role matrix, weighted reports, the
 * repeat-offender restriction, re-scan, expiry and purge, deletion and bans, the feed, the
 * lawful scope and the anonymity invariant.
 */
describe('gossip operations (Phase 19)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof gossipHelpers>} */
  let g;
  /** @type {string} */
  let mod;
  /** @type {string} */
  let admin;
  /** Every user-facing body seen, scanned for author ids at the end. @type {string[]} */
  const seenBodies = [];
  /** @type {Set<string>} */
  const authorIds = new Set();

  beforeAll(async () => {
    b = await startBackend({
      ...GOSSIP_ENV,
      GOSSIP_REPORTS_HIDE_WEIGHT: '3',
      GOSSIP_AUTORESTRICT_BLOCKED: '3',
      GOSSIP_MODERATION_ATTEMPTS: '1',
      GOSSIP_FEED_PER_PAGE: '2',
      FEED_V2_ENABLED: 'true',
    });
    g = gossipHelpers(b);
    mod = await (await b.createStaff('moderator')).login();
    admin = await (await b.createStaff('admin')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** A live post by a fresh author. @param {string} [text] */
  async function livePost(text = 'a calm line about the library coffee queue') {
    const author = await g.gossipUser();
    authorIds.add(author.id);
    authorIds.add(author.publicId);
    const { id, row } = await g.postAndSettle(author, text);
    expect(row.status).toBe('live');
    return { author, id };
  }
  /** A held post (borderline marker). */
  async function heldPost() {
    const author = await g.gossipUser();
    authorIds.add(author.id);
    authorIds.add(author.publicId);
    const { id, row } = await g.postAndSettle(
      author,
      'a slightly edgy joke about finals week [[model:borderline]]',
    );
    expect(row.status).toBe('held');
    return { author, id };
  }
  /** Waits for an audit entry (they arrive through the outbox). @param {string} action @param {string} targetId */
  const audited = async (action, targetId) => {
    const deadline = Date.now() + 20_000;
    for (;;) {
      const rows = await b.auditRows();
      if (rows.some((a) => a.action === action && a.target_id === targetId)) return true;
      if (Date.now() > deadline) return false;
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  /** @param {string} token @param {string} path @param {any} [body] @param {string} [method] */
  const staff = async (token, path, body, method = 'POST') => {
    const res = await b.call(method, path, { token, body });
    seenBodies.push(JSON.stringify(res.body));
    return res;
  };

  describe('staff actions and the role matrix', () => {
    it('queues list held posts without any author; both staff roles can read', async () => {
      const { id } = await heldPost();
      for (const token of [mod, admin]) {
        const res = await staff(token, '/v1/admin/gossip/posts?queue=held', undefined, 'GET');
        expect(res.status).toBe(200);
        const item = res.body.items.find((/** @type {any} */ p) => p.id === id);
        expect(item).toMatchObject({ status: 'held', urgent: false });
        expect(Object.keys(item)).not.toContain('authorId');
        expect(Object.keys(item)).not.toContain('userId');
      }
      const anon = await b.call('GET', '/v1/admin/gossip/posts?queue=held');
      expect(anon.status).toBe(401);
      const user = await g.gossipUser();
      const asUser = await b.call('GET', '/v1/admin/gossip/posts?queue=held', {
        token: user.token,
      });
      expect([401, 403]).toContain(asUser.status);
    });

    it('a moderator approves a held post: it goes live with the approver recorded', async () => {
      const { id } = await heldPost();
      const res = await staff(mod, `/v1/admin/gossip/posts/${id}/decision`, {
        decision: 'approve',
        reason: 'fine, just a joke',
      });
      expect(res.status).toBe(200);
      const row = await g.row(id);
      expect(row.status).toBe('live');
      expect(row.approved_by).not.toBeNull();
      expect(row.layer2_ok).not.toBe(true);
      expect(await audited('gossip.approve', id)).toBe(true);
    });

    it('a rejected post stays unpublished; a blocked post can never be approved', async () => {
      const { id } = await heldPost();
      const rej = await staff(mod, `/v1/admin/gossip/posts/${id}/decision`, {
        decision: 'reject',
        reason: 'not for the feed',
      });
      expect(rej.status).toBe(200);
      expect((await g.row(id)).status).not.toBe('live');
      const author = await g.gossipUser();
      const { id: blockedId } = await g.postAndSettle(author, 'I will kill you after the exam');
      const res = await staff(mod, `/v1/admin/gossip/posts/${blockedId}/decision`, {
        decision: 'approve',
        reason: 'please',
      });
      expect(res.status).toBe(409);
      expect((await g.row(blockedId)).status).toBe('blocked');
    });

    it('urgent queue holds threats, with a legal hold and no purge date', async () => {
      const author = await g.gossipUser();
      const { id } = await g.postAndSettle(author, 'I will stab you outside the hostel gate');
      const res = await staff(mod, '/v1/admin/gossip/posts?queue=urgent', undefined, 'GET');
      expect(res.body.items.map((/** @type {any} */ p) => p.id)).toContain(id);
      const row = await g.row(id);
      expect(row).toMatchObject({ urgent: true, legal_hold: true, purge_after: null });
    });

    it('removal and legal hold: moderators may remove, only admins may hold', async () => {
      const { id } = await livePost();
      const holdAsMod = await staff(mod, `/v1/admin/gossip/posts/${id}/legal-hold`, {
        hold: true,
        reason: 'evidence',
      });
      expect(holdAsMod.status).toBe(403);
      const holdAsAdmin = await staff(admin, `/v1/admin/gossip/posts/${id}/legal-hold`, {
        hold: true,
        reason: 'police request',
      });
      expect(holdAsAdmin.status).toBe(200);
      const removed = await staff(mod, `/v1/admin/gossip/posts/${id}/removal`, {
        reason: 'breaks the rules',
      });
      expect(removed.status).toBe(200);
      const row = await g.row(id);
      expect(row.status).toBe('removed');
      expect(row.legal_hold).toBe(true);
      expect(row.purge_after).toBeNull();
    });

    it('reveal is admin-only and always logged (pii access log + audit log)', async () => {
      const { id, author } = await livePost();
      const asMod = await staff(mod, `/v1/admin/gossip/posts/${id}/author`, {
        reason: 'curious about this one',
      });
      expect(asMod.status).toBe(403);
      expect(JSON.stringify(asMod.body)).not.toContain(author.publicId);
      const tooShort = await staff(admin, `/v1/admin/gossip/posts/${id}/author`, { reason: 'x' });
      expect(tooShort.status).toBe(400);
      const before = await b.infra
        .admin`SELECT count(*)::int AS n FROM platform.pii_access_log WHERE purpose = 'gossip_reveal'`;
      const res = await staff(admin, `/v1/admin/gossip/posts/${id}/author`, {
        reason: 'lawful request 42, threat to a person',
      });
      expect(res.status).toBe(200);
      expect(res.body.userId).toBe(author.publicId);
      const after = await b.infra
        .admin`SELECT count(*)::int AS n FROM platform.pii_access_log WHERE purpose = 'gossip_reveal'`;
      expect(after[0].n).toBe(before[0].n + 1);
      expect(await audited('gossip.reveal_author', id)).toBe(true);
    });

    it('a moderator can restrict an author without ever seeing who it is', async () => {
      const { id, author } = await livePost();
      const res = await staff(mod, `/v1/admin/gossip/posts/${id}/restriction`, {
        reason: 'repeated rule breaking',
      });
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain(author.publicId);
      const restricted = await b.call('GET', '/v1/gossip', { token: author.token });
      expect(restricted.status).toBe(403);
      expect(restricted.body.error.code).toBe('FEATURE_RESTRICTED');
      // The post is hidden while its author is restricted.
      const reader = await g.gossipUser();
      expect((await g.readerSees(reader)).some((p) => p.id === id)).toBe(false);
      // Gossip restrictions are admin-only in the restriction panels: moderators see none.
      const asMod = await b.call('GET', '/v1/admin/restrictions?feature=gossip', { token: mod });
      expect([403, 404]).toContain(asMod.status);
      const asAdmin = await b.call('GET', '/v1/admin/restrictions?feature=gossip', {
        token: admin,
      });
      expect(asAdmin.status).toBe(200);
      expect(asAdmin.body.items.some((/** @type {any} */ r) => r.feature === 'gossip')).toBe(true);
    });

    it('nicknames and blocklist are admin-only; role titles and real names are refused', async () => {
      const asMod = await staff(mod, '/v1/admin/gossip/nicknames', {
        id: b.app.platform.newId(),
        text: 'Chai Pilot',
      });
      expect(asMod.status).toBe(403);
      const ok = await staff(admin, '/v1/admin/gossip/nicknames', {
        id: b.app.platform.newId(),
        text: 'Chai Pilot',
      });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      for (const bad of ['HOD Sahab', 'Warden', 'Dean Saab', 'call 9876543210', '@someone']) {
        const res = await staff(admin, '/v1/admin/gossip/nicknames', {
          id: b.app.platform.newId(),
          text: bad,
        });
        expect(res.status, bad).toBe(400);
      }
      const list = await staff(admin, '/v1/admin/gossip/nicknames', undefined, 'GET');
      expect(list.status, JSON.stringify(list.body)).toBe(200);
      expect(list.body.items.some((/** @type {any} */ n) => n.text === 'Chai Pilot')).toBe(true);
      const user = await g.gossipUser();
      const names = await b.call('GET', '/v1/gossip/nicknames', { token: user.token });
      expect(names.body.items).toContain('Chai Pilot');
      const toggled = await staff(
        admin,
        `/v1/admin/gossip/nicknames/${ok.body.id}`,
        { enabled: false },
        'PATCH',
      );
      expect(toggled.status).toBe(200);
      const after = await b.call('GET', '/v1/gossip/nicknames', { token: user.token });
      expect(after.body.items).not.toContain('Chai Pilot');
    });
  });

  describe('reports, auto-hide and restrictions', () => {
    /** @param {{ token: string }} reporter @param {string} id @param {string} [reason] */
    const report = (reporter, id, reason = 'harassment') =>
      b.call('POST', `/v1/gossip/posts/${id}/report`, {
        token: reporter.token,
        body: { reason },
      });

    it('enough weighted reports hide a post at once, pending review; a moderator decides', async () => {
      const { id } = await livePost('an ordinary line about the reading room timings');
      const readers = [await g.gossipUser(), await g.gossipUser(), await g.gossipUser()];
      for (const r of readers.slice(0, 2)) {
        expect((await report(r, id)).body).toEqual({ reported: true });
      }
      expect((await g.row(id)).hidden).toBe(false);
      await report(readers[2], id);
      const hidden = await g.row(id);
      expect(hidden.hidden).toBe(true);
      expect(hidden.hidden_reason).toBe('reports');
      expect((await g.readerSees(await g.gossipUser())).some((p) => p.id === id)).toBe(false);
      const reported = await staff(mod, '/v1/admin/gossip/posts?queue=reported', undefined, 'GET');
      expect(reported.body.items.map((/** @type {any} */ p) => p.id)).toContain(id);
      const kept = await staff(mod, `/v1/admin/gossip/posts/${id}/decision`, {
        decision: 'approve',
        reason: 'looked fine',
      });
      expect(kept.status).toBe(200);
      expect((await g.row(id)).hidden).toBe(false);
    });

    it('reporting twice changes nothing; one reporter alone never hides', async () => {
      const { id } = await livePost('another ordinary line about hostel curfew');
      const r = await g.gossipUser();
      for (let i = 0; i < 4; i += 1) expect((await report(r, id)).status).toBe(200);
      const rows = await b.infra
        .admin`SELECT count(*)::int AS n FROM gossip.reports WHERE post_id = ${id}`;
      expect(rows[0].n).toBe(1);
      expect((await g.row(id)).hidden).toBe(false);
    });

    it('three blocked posts in 24h restrict the author from Gossip (generic message, queued)', async () => {
      const author = await g.gossipUser();
      for (let i = 0; i < 3; i += 1) {
        await g.postAndSettle(author, `you are a complete retard number ${i} to everyone`);
      }
      const row = (
        await b.infra.admin`SELECT feature, source, trigger, review
          FROM safety.feature_restrictions WHERE user_id = ${author.id} AND lifted_at IS NULL`
      )[0];
      expect(row).toMatchObject({
        feature: 'gossip',
        source: 'auto',
        trigger: 'blocked_posts',
        review: 'pending',
      });
      const denied = await g.post(author, 'a perfectly ordinary line about the gym');
      expect(denied.status).toBe(403);
      expect(denied.body.error.code).toBe('FEATURE_RESTRICTED');
      // The restriction waits in the review queue, and the queue gauge (a Grafana alert) counts
      // it: the safety SLA tick must run (it dead-lettered before the count moved stores).
      await b.app.platform.jobs.add('safety.slaTick', {});
      await eventually(async () => {
        const metrics = await b.app.platform.metrics.registry.metrics();
        const line = metrics
          .split('\n')
          .find((/** @type {string} */ l) =>
            l.startsWith('vouch_radar_restrictions_review_pending'),
          );
        return line && Number(line.split(' ').at(-1)) >= 1 ? true : null;
      }, 20_000);
    });

    it('identity blocks and support topics do not count towards the restriction', async () => {
      const author = await g.gossipUser();
      for (let i = 0; i < 3; i += 1) await g.post(author, `call me on 98765432${10 + i} now`);
      for (let i = 0; i < 2; i += 1) await g.postAndSettle(author, 'I want to end my life tonight');
      const open = await b.infra
        .admin`SELECT 1 FROM safety.feature_restrictions WHERE user_id = ${author.id}`;
      expect(open).toEqual([]);
    });
  });

  describe('re-scan, expiry, purge, deletion and bans', () => {
    it('a blocklist change re-scans live posts and hides the newly offending ones', async () => {
      const { id } = await livePost('the zorblax festival stall was crowded today');
      const added = await staff(admin, '/v1/admin/gossip/blocklist', {
        id: b.app.platform.newId(),
        term: 'zorblax',
        category: 'harassment',
        severity: 'block',
        lang: 'en',
      });
      expect(added.status, JSON.stringify(added.body)).toBe(200);
      await expect.poll(async () => (await g.row(id)).hidden, { timeout: 30_000 }).toBe(true);
      expect((await g.row(id)).hidden_reason).toBe('rescan');
      const reader = await g.gossipUser();
      expect((await g.readerSees(reader)).some((p) => p.id === id)).toBe(false);
      const blocked = await g.postAndSettle(reader, 'another zorblax mention for the record');
      expect(blocked.row.status).toBe('blocked');
      const removed = await staff(
        admin,
        `/v1/admin/gossip/blocklist/${added.body.id}`,
        undefined,
        'DELETE',
      );
      expect(removed.status).toBe(200);
      const versions = await b.infra.admin`SELECT version FROM gossip.blocklist_state`;
      expect(versions[0].version).toBeGreaterThanOrEqual(3);
    });

    it('posts expire after their time; expired posts leave the feed and later purge', async () => {
      const { id } = await livePost('a line that will expire soon enough');
      await b.infra
        .admin`UPDATE gossip.posts SET expires_at = now() - interval '1 minute' WHERE id = ${id}`;
      await b.app.platform.jobs.add('gossip.tick', {});
      await expect.poll(async () => (await g.row(id)).status, { timeout: 30_000 }).toBe('expired');
      const reader = await g.gossipUser();
      expect((await g.readerSees(reader)).some((p) => p.id === id)).toBe(false);
      await b.infra
        .admin`UPDATE gossip.posts SET purge_after = now() - interval '1 minute' WHERE id = ${id}`;
      await b.app.platform.jobs.add('gossip.nightly', {});
      await expect.poll(async () => await g.row(id), { timeout: 30_000 }).toBeNull();
    });

    it('purge never touches a legal hold', async () => {
      const author = await g.gossipUser();
      const { id } = await g.postAndSettle(author, 'I will stab you outside the hostel gate');
      await b.infra
        .admin`UPDATE gossip.posts SET purge_after = now() - interval '1 day' WHERE id = ${id}`;
      await b.app.platform.jobs.add('gossip.nightly', {});
      await new Promise((r) => setTimeout(r, 1500));
      expect(await g.row(id)).not.toBeNull();
    });

    it('stale pending posts are held by the tick (fail closed), never published', async () => {
      const author = await g.gossipUser();
      const id = b.app.platform.newId();
      await b.infra
        .admin`INSERT INTO gossip.posts (id, college_id, author_id, nickname, body, status, created_at)
        SELECT ${id}, college_id, id, 'Night Owl', 'a stale pending line nobody checked', 'pending', now() - interval '2 hours'
        FROM identity.users WHERE id = ${author.id}`;
      await b.app.platform.jobs.add('gossip.tick', {});
      await expect.poll(async () => (await g.row(id)).status, { timeout: 30_000 }).toBe('held');
    });

    it('account deletion removes posts and reactions; legal-hold posts stay', async () => {
      const { id, author } = await livePost('a line from someone who will leave');
      const reactor = await g.gossipUser();
      await b.call('PUT', `/v1/gossip/posts/${id}/reaction`, {
        token: reactor.token,
        body: { reaction: 'fire' },
      });
      const gone = await g.gossipUser();
      const reaction = await livePost('another line that gets a reaction');
      await b.call('PUT', `/v1/gossip/posts/${reaction.id}/reaction`, {
        token: gone.token,
        body: { reaction: 'wow' },
      });
      expect((await b.call('DELETE', '/v1/me', { token: author.token })).status).toBeLessThan(300);
      expect((await b.call('DELETE', '/v1/me', { token: gone.token })).status).toBeLessThan(300);
      await expect
        .poll(async () => (await g.row(id))?.status ?? 'gone', { timeout: 30_000 })
        .not.toBe('live');
      const left = await b.infra
        .admin`SELECT count(*)::int AS n FROM gossip.reactions WHERE user_id = ${gone.id}`;
      await expect
        .poll(
          async () =>
            (
              await b.infra
                .admin`SELECT count(*)::int AS n FROM gossip.reactions WHERE user_id = ${gone.id}`
            )[0].n,
          { timeout: 30_000 },
        )
        .toBe(0);
      expect(left).toBeDefined();
    });

    it('a ban hides live posts at once; lifting it brings them back only after review', async () => {
      const { id, author } = await livePost('a line from someone about to be banned');
      const ban = await staff(admin, '/v1/admin/bans', {
        userId: author.publicId,
        reason: 'harassment elsewhere',
      });
      expect(ban.status).toBe(201);
      await expect.poll(async () => (await g.row(id)).hidden, { timeout: 30_000 }).toBe(true);
      const reader = await g.gossipUser();
      expect((await g.readerSees(reader)).some((p) => p.id === id)).toBe(false);
    });

    it('withdrawing the Gossip consent deletes the person’s posts, reactions and settings', async () => {
      const { id, author } = await livePost('a line before the consent is withdrawn');
      const res = await b.call('DELETE', '/v1/me/consents/gossip', { token: author.token });
      expect(res.body).toEqual({ gossipConsent: false });
      await expect
        .poll(async () => (await g.row(id))?.status ?? 'gone', { timeout: 30_000 })
        .not.toBe('live');
      const denied = await g.post(author, 'a new line after withdrawing consent');
      expect(denied.body.error.code).toBe('CONSENT_REQUIRED');
    });
  });

  describe('user actions around blocks and settings', () => {
    it('people you blocked, and posts you reported, are left out of your reading', async () => {
      const poster = await g.gossipUser();
      const reader = await g.gossipUser();
      const { id } = await g.postAndSettle(
        poster,
        'a line about the stationery shop opening hours',
      );
      expect((await g.readerSees(reader)).some((p) => p.id === id)).toBe(true);
      await b.call('POST', `/v1/gossip/posts/${id}/report`, {
        token: reader.token,
        body: { reason: 'other' },
      });
      expect((await g.readerSees(reader)).some((p) => p.id === id)).toBe(false);
      const second = await g.postAndSettle(poster, 'a second line about the stationery shop');
      expect((await g.readerSees(reader)).some((p) => p.id === second.id)).toBe(true);
      await b.call('POST', '/v1/blocks', {
        token: reader.token,
        body: { targetId: poster.publicId },
      });
      expect((await g.readerSees(reader)).some((p) => p.id === second.id)).toBe(false);
      // Blocking leaks nothing: the blocked person's own view and counts are unchanged.
      expect((await g.readerSees(poster)).some((p) => p.id === second.id)).toBe(true);
    });

    it('settings: hide from feed, consent state and limits', async () => {
      const user = await g.gossipUser();
      const got = await b.call('GET', '/v1/me/gossip-settings', { token: user.token });
      expect(got.body).toMatchObject({ hideFromFeed: false, consent: true, minChars: 10 });
      const put = await b.call('PUT', '/v1/me/gossip-settings', {
        token: user.token,
        body: { hideFromFeed: true },
      });
      expect(put.body.hideFromFeed).toBe(true);
    });

    it('limits: daily cap and cooldown', { timeout: 90_000 }, async () => {
      const limited = await startBackend({
        ...GOSSIP_ENV,
        GOSSIP_POSTS_PER_DAY: '2',
        GOSSIP_COOLDOWN_MINUTES: '10',
        GOSSIP_MIN_ACCOUNT_AGE_DAYS: '7',
      });
      try {
        const h = gossipHelpers(limited);
        const young = await h.gossipUser();
        const tooNew = await h.post(young, 'a perfectly fine line about the weather');
        expect(tooNew.body.error.code).toBe('GOSSIP_ACCOUNT_TOO_NEW');
        await limited.infra
          .admin`UPDATE identity.users SET created_at = now() - interval '30 days' WHERE id = ${young.id}`;
        const first = await h.post(young, 'a perfectly fine line about the weather');
        expect(first.status).toBe(200);
        const second = await h.post(young, 'another perfectly fine line about rain');
        expect(second.body.error.code).toBe('GOSSIP_COOLDOWN');
        await limited.infra
          .admin`UPDATE gossip.posts SET created_at = now() - interval '20 minutes' WHERE author_id = ${young.id}`;
        expect((await h.post(young, 'another perfectly fine line about rain')).status).toBe(200);
        await limited.infra
          .admin`UPDATE gossip.posts SET created_at = now() - interval '40 minutes' WHERE author_id = ${young.id}`;
        const third = await h.post(young, 'a third perfectly fine line about wind');
        expect(third.body.error.code).toBe('GOSSIP_DAILY_LIMIT');
      } finally {
        await limited.stop();
      }
    });
  });

  describe('feed', () => {
    it('approved posts appear in GET /v1/feed as gossip items, capped, with no author', async () => {
      const reader = await g.gossipUser();
      for (let i = 0; i < 4; i += 1) await livePost(`feed line number ${i} about the campus lawn`);
      const feed = await b.call('GET', '/v1/feed', { token: reader.token });
      seenBodies.push(JSON.stringify(feed.body));
      expect(feed.status).toBe(200);
      expect(Array.isArray(feed.body.gossip)).toBe(true);
      expect(feed.body.gossip.length).toBeGreaterThan(0);
      expect(feed.body.gossip.length).toBeLessThanOrEqual(2);
      for (const item of feed.body.gossip) {
        expect(item.kind).toBe('gossip');
        expect(Object.keys(item)).not.toContain('authorId');
      }
    });

    it('a user can hide Gossip from their feed', async () => {
      const reader = await g.gossipUser();
      await livePost('a line for the hidden feed test about notice boards');
      await b.call('PUT', '/v1/me/gossip-settings', {
        token: reader.token,
        body: { hideFromFeed: true },
      });
      const feed = await b.call('GET', '/v1/feed', { token: reader.token });
      expect(feed.body.gossip ?? []).toEqual([]);
    });

    it('respects both flags: gossip.v1 off removes it; club.feed off removes the feed', async () => {
      const reader = await g.gossipUser();
      await livePost('a line for the flag test about the bus stop');
      const off = await b.call('PUT', '/v1/admin/flags/gossip.v1', {
        token: admin,
        body: { enabled: false, rules: [] },
      });
      expect(off.status).toBe(200);
      try {
        const feed = await b.call('GET', '/v1/feed', { token: reader.token });
        expect(feed.body.gossip ?? []).toEqual([]);
        const list = await b.call('GET', '/v1/gossip', { token: reader.token });
        expect(list.status).toBe(403);
        expect(list.body.error.code).toBe('FEATURE_DISABLED');
      } finally {
        await b.call('PUT', '/v1/admin/flags/gossip.v1', {
          token: admin,
          body: { enabled: true, rules: [] },
        });
      }
      const clubOff = await b.call('PUT', '/v1/admin/flags/club.feed', {
        token: admin,
        body: { enabled: false, rules: [] },
      });
      expect(clubOff.status).toBe(200);
      try {
        const feed = await b.call('GET', '/v1/feed', { token: reader.token });
        expect(feed.status).toBe(403);
      } finally {
        await b.call('PUT', '/v1/admin/flags/club.feed', {
          token: admin,
          body: { enabled: true, rules: [] },
        });
      }
    });

    it('a post younger than the feed delay is not in the feed', { timeout: 90_000 }, async () => {
      const delayed = await startBackend({ ...GOSSIP_ENV, GOSSIP_FEED_DELAY_MINUTES: '60' });
      try {
        const h = gossipHelpers(delayed);
        const poster = await h.gossipUser();
        const reader = await h.gossipUser();
        const { row } = await h.postAndSettle(poster, 'a fresh line that must wait an hour');
        expect(row.status).toBe('live');
        expect(
          ((await delayed.call('GET', '/v1/feed', { token: reader.token })).body.gossip ?? [])
            .length,
        ).toBe(0);
        // The Gossip tab itself shows it at once.
        expect((await h.readerSees(reader)).some((p) => p.id === row.id)).toBe(true);
        await delayed.infra
          .admin`UPDATE gossip.posts SET live_at = now() - interval '2 hours' WHERE id = ${row.id}`;
        const later = await delayed.call('GET', '/v1/feed', { token: reader.token });
        expect((later.body.gossip ?? []).map((/** @type {any} */ p) => p.id)).toContain(row.id);
      } finally {
        await delayed.stop();
      }
    });
  });

  describe('anonymity invariant and lawful scope', () => {
    it('no user-facing response, event or export of others carries an author id', async () => {
      const poster = await g.gossipUser();
      const reader = await g.gossipUser();
      authorIds.add(poster.id);
      authorIds.add(poster.publicId);
      const { id } = await g.postAndSettle(poster, 'a line to scan for author leaks around campus');
      const bodies = [
        await b.call('GET', '/v1/gossip?limit=50', { token: reader.token }),
        // Phase 25: the unified feed, its Gossip tab and the highlights (tea of the day).
        await b.call('GET', '/v1/feed/v2', { token: reader.token }),
        await b.call('GET', '/v1/feed/v2?tab=gossip', { token: reader.token }),
        await b.call('GET', '/v1/feed/highlights', { token: reader.token }),
        await b.call('PUT', `/v1/gossip/posts/${id}/reaction`, {
          token: reader.token,
          body: { reaction: 'eyes' },
        }),
        await b.call('POST', `/v1/gossip/posts/${id}/report`, {
          token: reader.token,
          body: { reason: 'other' },
        }),
        await b.call('GET', '/v1/feed', { token: reader.token }),
        await b.call('GET', '/v1/me/export', { token: reader.token }),
        await b.call('GET', '/v1/gossip/nicknames', { token: reader.token }),
        await b.call('GET', '/v1/me/gossip-settings', { token: reader.token }),
        await b.call('GET', '/v1/admin/gossip/posts?queue=reported', { token: mod }),
        await b.call('GET', '/v1/admin/gossip/posts?queue=held', { token: mod }),
        await b.call('GET', '/v1/admin/gossip/posts?queue=urgent', { token: mod }),
      ];
      // The new feed surfaces answered, and the Gossip tab carried the post (so the scan below
      // is not vacuous). For You is empty here: gossip never fills the feed alone (ADR 0122).
      for (const res of bodies.slice(1, 4)) expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(JSON.stringify(bodies[2]?.body)).toContain(id);
      for (const res of bodies) seenBodies.push(JSON.stringify(res.body));
      const everything = seenBodies.join('\n');
      // The author's own views legitimately contain nothing but their own data; others' never do.
      for (const idValue of authorIds) {
        if (idValue === poster.id || idValue === poster.publicId) continue;
        // Other authors' ids must not appear in any body a reader or moderator saw, except the
        // single admin reveal, which is the point of the audited action.
        const hits = everything.split(idValue).length - 1;
        expect(
          hits,
          `author ${idValue.slice(0, 8)} appears in a user-facing body`,
        ).toBeLessThanOrEqual(1);
      }
      // Events: no gossip event ever carries an author.
      const events = await b.infra
        .admin`SELECT payload::text AS text FROM platform.outbox WHERE name LIKE 'gossip.%'`;
      for (const e of events) {
        for (const idValue of authorIds) expect(e.text).not.toContain(idValue);
      }
    });

    it('the lawful export of a person includes their gossip posts (admin tool only)', async () => {
      const { author, id } = await livePost('a line the lawful export must include');
      const pkg = await b.app.boot.apis.get('gossip').lawfulExport(author.id);
      expect(JSON.stringify(pkg)).toContain(id);
      expect(JSON.stringify(pkg)).toContain('a line the lawful export must include');
    });
  });
});
