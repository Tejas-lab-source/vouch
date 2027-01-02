// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { COLLEGE_ID, startBackend } from '../phase10/harness.js';

/**
 * Phase 33, Stage 6: a college's opening date (Discover and swiping wait; sign-up, profile and
 * accounts do not change) and the waitlist for colleges that are not open (email only, consent,
 * rate limits, removal).
 */
describe('Phase 33 launch: opening date and waitlist', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {string} */
  let admin;
  /** @type {any} */
  let a;
  /** @type {any} */
  let c;

  /** @param {string} key @param {boolean} on */
  async function setFlag(key, on) {
    await b.infra.admin`INSERT INTO platform.feature_flags (key, enabled) VALUES (${key}, ${on})
      ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled`;
    await b.app.platform.flags.invalidate();
  }

  /** @param {string | null} opensAt */
  const setOpening = (opensAt) =>
    b.call('PUT', `/v1/admin/college-openings/${COLLEGE_ID}`, {
      token: admin,
      body: { opensAt },
    });

  beforeAll(async () => {
    b = await startBackend();
    admin = await (await b.createStaff('admin')).login();
    a = await b.signUp();
    c = await b.signUp();
    for (const u of [a, c]) {
      await b.completeProfile(u);
      await b.activateProfile(u);
    }
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => b?.stop(), HOOK_TIMEOUT_MS);

  it('no opening date: Discover, swiping and config behave as before', async () => {
    expect((await b.call('GET', '/v1/deck', { token: a.token })).status).toBe(200);
    const config = await b.call('GET', '/v1/config', { token: a.token });
    expect(config.body.opening ?? null).toBeNull();
  });

  it('a future date: Discover and swipes wait; the profile and the account do not change', async () => {
    const future = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const put = await setOpening(future);
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ id: COLLEGE_ID, opensAt: future });
    expect(put.body.members).toBeGreaterThanOrEqual(2);

    const deck = await b.call('GET', '/v1/deck', { token: a.token });
    expect(deck.status).toBe(403);
    expect(deck.body.error).toMatchObject({
      code: 'FEATURE_DISABLED',
      details: { reason: 'not_open_yet', opensAt: future },
    });
    const swipe = await b.call('POST', '/v1/swipes', {
      token: a.token,
      headers: { 'idempotency-key': crypto.randomUUID() },
      body: { swipeId: crypto.randomUUID(), targetId: c.publicId, direction: 'like' },
    });
    expect(swipe.status).toBe(403);
    expect(swipe.body.error.details.reason).toBe('not_open_yet');

    const config = await b.call('GET', '/v1/config', { token: a.token });
    expect(config.body.opening).toEqual({ opensAt: future });
    // Editing the profile still works, and nobody became inactive.
    expect((await b.call('GET', '/v1/me/profile', { token: a.token })).status).toBe(200);
    const users = await b.infra.admin`SELECT status FROM identity.users
      WHERE id = ANY(${[a.id, c.id]}::uuid[])`;
    expect(users.map((/** @type {any} */ u) => u.status)).toEqual(['active', 'active']);

    const audit = await b.infra.admin`SELECT action, target_id FROM admin.audit_log
      WHERE action = 'college.opening' ORDER BY created_at`;
    expect(audit.at(-1)).toMatchObject({ action: 'college.opening', target_id: COLLEGE_ID });
  });

  it('clearing the date (or a date in the past) opens the college again', async () => {
    expect((await setOpening(null)).body.opensAt).toBeNull();
    expect((await b.call('GET', '/v1/deck', { token: a.token })).status).toBe(200);
    await setOpening(new Date(Date.now() - 60_000).toISOString());
    expect((await b.call('GET', '/v1/deck', { token: a.token })).status).toBe(200);
    await setOpening(null);
  });

  it('only admins may set a date', async () => {
    const res = await b.call('PUT', `/v1/admin/college-openings/${COLLEGE_ID}`, {
      token: a.token,
      body: { opensAt: null },
    });
    expect([401, 403]).toContain(res.status);
    const listed = await b.call('GET', '/v1/admin/college-openings', { token: admin });
    expect(listed.status).toBe(200);
    expect(listed.body.items.some((/** @type {any} */ i) => i.id === COLLEGE_ID)).toBe(true);
  });

  it('waitlist: off by default; email only, sealed, with consent; same answer twice; removable', async () => {
    const email = `Someone.${Date.now()}@other-college.example.org`;
    const body = { email, turnstileToken: 'dev', consent: true };
    expect((await b.call('POST', '/v1/waitlist', { body })).status).toBe(403);

    await setFlag('launch.waitlist.v1', true);
    const noConsent = await b.call('POST', '/v1/waitlist', { body: { ...body, consent: false } });
    expect(noConsent.status).toBe(400);
    const first = await b.call('POST', '/v1/waitlist', { body });
    expect(first.status).toBe(200);
    expect(first.body.joined).toBe(true);
    const second = await b.call('POST', '/v1/waitlist', { body });
    expect(Object.keys(second.body).sort()).toEqual(['joined', 'removeCode']);

    const rows = await b.infra.admin`SELECT domain, marketing, email_enc, consent_version
      FROM identity.waitlist WHERE domain = 'other-college.example.org'`;
    expect(rows).toHaveLength(1);
    expect(rows[0].marketing).toBe(false);
    expect(Buffer.from(rows[0].email_enc).toString('utf8')).not.toContain('other-college');

    // A college that is already open: nothing is stored (they can sign up), same answer.
    const open = await b.call('POST', '/v1/waitlist', {
      body: { ...body, email: `x${Date.now()}@northfield.example.edu` },
    });
    expect(open.body.joined).toBe(true);
    const openRows = await b.infra.admin`SELECT 1 FROM identity.waitlist
      WHERE domain = 'northfield.example.edu'`;
    expect(openRows).toHaveLength(0);

    // A wrong code removes nothing; the latest code removes the entry (flag off too).
    await setFlag('launch.waitlist.v1', false);
    const wrong = await b.call('POST', '/v1/waitlist/remove', {
      body: { email, removeCode: first.body.removeCode },
    });
    expect(wrong.status).toBe(200);
    expect(
      await b.infra.admin`SELECT 1 FROM identity.waitlist
      WHERE domain = 'other-college.example.org'`,
    ).toHaveLength(1);
    await b.call('POST', '/v1/waitlist/remove', {
      body: { email, removeCode: second.body.removeCode },
    });
    expect(
      await b.infra.admin`SELECT 1 FROM identity.waitlist
      WHERE domain = 'other-college.example.org'`,
    ).toHaveLength(0);
  });

  it('waitlist: rate-limited per address', async () => {
    await setFlag('launch.waitlist.v1', true);
    const body = {
      email: `limit.${Date.now()}@far-away.example.org`,
      turnstileToken: 'dev',
      consent: true,
    };
    const statuses = [];
    for (let i = 0; i < 4; i += 1)
      statuses.push((await b.call('POST', '/v1/waitlist', { body })).status);
    expect(statuses.slice(0, 3)).toEqual([200, 200, 200]);
    expect(statuses[3]).toBe(429);
    await setFlag('launch.waitlist.v1', false);
  });
});
