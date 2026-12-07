// @ts-check
import { GOSSIP_CONSENT_VERSION } from '@vouch/contracts';
import { expect } from 'vitest';

/** Test settings: new accounts may post, with no cooldown, and a roomy daily limit. */
export const GOSSIP_ENV = {
  GOSSIP_ENABLED: 'true',
  TEXT_MODERATION_PROVIDER: 'fake',
  GOSSIP_MIN_ACCOUNT_AGE_DAYS: '0',
  GOSSIP_COOLDOWN_MINUTES: '0',
  GOSSIP_POSTS_PER_DAY: '50',
  RATE_LIMIT_USER_MINUTE: '6000',
  GOSSIP_POST_PER_MINUTE: '600',
  GOSSIP_READ_PER_MINUTE: '600',
  GOSSIP_PRECHECK_PER_MINUTE: '600',
  GOSSIP_REACT_PER_MINUTE: '600',
  GOSSIP_REPORTS_PER_HOUR: '200',
  GOSSIP_FEED_DELAY_MINUTES: '0',
  GOSSIP_FEED_CACHE_SECONDS: '0',
  GOSSIP_NAMES_CACHE_SECONDS: '0',
  GOSSIP_AUTORESTRICT_BLOCKED: '3',
  // Test accounts are new and made together; let them count as reporters.
  REPORTER_MIN_ACCOUNT_DAYS: '0',
  REPORT_BURST_LINKED: '50',
};

/**
 * Helpers shared by the Gossip integration tests.
 * @param {Awaited<ReturnType<typeof import('../phase10/harness.js').startBackend>>} b
 */
export function gossipHelpers(b) {
  /** @param {{ consent?: boolean }} [opts] */
  async function gossipUser({ consent = true } = {}) {
    const user = await b.signUp();
    await b.completeProfile(user);
    if (consent) {
      const res = await b.call('POST', '/v1/me/consents/gossip', {
        token: user.token,
        body: { textVersion: GOSSIP_CONSENT_VERSION },
      });
      expect(res.status).toBe(200);
    }
    return user;
  }
  /** @param {{ token: string }} user */
  async function nickname(user) {
    const res = await b.call('GET', '/v1/gossip/nicknames', { token: user.token });
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThan(5);
    return /** @type {string} */ (res.body.items[0]);
  }
  /**
   * Posts and returns the raw answer. @param {{ token: string }} user @param {string} body
   * @param {{ postId?: string, nickname?: string }} [opts]
   */
  async function post(user, body, opts = {}) {
    return b.call('POST', '/v1/gossip/posts', {
      token: user.token,
      body: {
        postId: opts.postId ?? b.app.platform.newId(),
        nickname: opts.nickname ?? (await nickname(user)),
        body,
      },
    });
  }
  /** @param {string} id */
  const row = async (id) =>
    (await b.infra.admin`SELECT * FROM gossip.posts WHERE id = ${id}`)[0] ?? null;
  /**
   * Waits for the background check to finish. @param {string} id
   * @param {string[]} [until]
   */
  async function settled(id, until = ['live', 'held', 'blocked', 'removed']) {
    const deadline = Date.now() + 30_000;
    for (;;) {
      const r = await row(id);
      if (r && until.includes(r.status)) return r;
      if (Date.now() > deadline) throw new Error(`post ${id} stayed ${r?.status}`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  /** Posts and waits for the verdict. @param {{ token: string }} user @param {string} body */
  async function postAndSettle(user, body, opts = {}) {
    const res = await post(user, body, opts);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const id = res.body.post.id;
    return { res, id, row: await settled(id) };
  }
  /** Every live post an ordinary reader sees. @param {{ token: string }} user */
  async function readerSees(user) {
    const res = await b.call('GET', '/v1/gossip?limit=50', { token: user.token });
    expect(res.status).toBe(200);
    return /** @type {any[]} */ (res.body.items);
  }
  return { gossipUser, nickname, post, row, settled, postAndSettle, readerSees };
}
