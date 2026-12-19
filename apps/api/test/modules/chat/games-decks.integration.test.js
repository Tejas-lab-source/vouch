// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';

/**
 * The deck manager (Phase 22, ADR 0099): admin only, every change audited, and the deck linter
 * decides what may be saved: a prompt that asks for a photo, a place or contact details is refused
 * and nothing is stored.
 */
describe('chat games deck manager', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {string} */
  let admin;
  /** @type {string} */
  let mod;

  beforeAll(async () => {
    b = await startBackend({ CHAT_GAMES_ENABLED: 'true' });
    admin = await (await b.createStaff('admin')).login();
    mod = await (await b.createStaff('moderator')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {string} token @param {string} path @param {any} [body] @param {string} [method] */
  const call = (token, path, body, method = 'POST') => b.call(method, path, { token, body });
  const good = {
    game: 'truth_or_dare',
    kind: 'truth',
    intensity: 'chill',
    deck: 'general',
    lang: 'en',
    text: 'What is a small thing that always makes your day better?',
    options: null,
  };
  /** @param {string} action @param {string} targetId */
  const audited = async (action, targetId) => {
    const deadline = Date.now() + 20_000;
    for (;;) {
      const rows = await b.auditRows();
      if (rows.some((a) => a.action === action && a.target_id === targetId)) return true;
      if (Date.now() > deadline) return false;
      await new Promise((r) => setTimeout(r, 100));
    }
  };

  it('only admins may use it', async () => {
    const forbidden = await call(mod, '/v1/admin/games/prompts', good);
    expect(forbidden.status).toBe(403);
    const list = await call(mod, '/v1/admin/games/prompts?status=active', undefined, 'GET');
    expect(list.status).toBe(403);
  });

  it('create, edit (a new version) and retire are each audited; the list shows skip statistics', async () => {
    const created = await call(admin, '/v1/admin/games/prompts', good);
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    const id = created.body.id;
    expect(created.body).toMatchObject({ status: 'active', seeded: false, version: 1 });
    expect(await audited('chat.game_prompt_created', id)).toBe(true);

    const edited = await call(
      admin,
      `/v1/admin/games/prompts/${id}`,
      { ...good, text: 'What is a tiny habit you secretly love?' },
      'PUT',
    );
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect(edited.body.version).toBe(2);
    expect(await audited('chat.game_prompt_updated', id)).toBe(true);

    const list = await call(admin, '/v1/admin/games/prompts?sort=skipped', undefined, 'GET');
    expect(list.status).toBe(200);
    expect(list.body.items.find((/** @type {any} */ p) => p.id === id)).toMatchObject({
      shown: 0,
      skipped: 0,
      skipRate: 0,
    });

    const retired = await call(admin, `/v1/admin/games/prompts/${id}/retire`, undefined);
    expect(retired.status).toBe(200);
    expect(retired.body.status).toBe('retired');
    expect(await audited('chat.game_prompt_retired', id)).toBe(true);
    const row = await b.infra.admin`SELECT status FROM chat.game_prompts WHERE id = ${id}`;
    expect(row[0].status).toBe('retired');
  }, 90_000);

  it('the linter rejects prompts that ask for photos, places, contact or money, in English, Hindi and Hinglish; nothing is stored', async () => {
    const bad = [
      'Send me a photo of what you are wearing right now',
      'Share your phone number with me',
      'Come to my room tonight',
      'अपनी फोटो भेजो अभी',
      'Apna number do mujhe abhi',
      'Send me 500 rupees on UPI',
    ];
    for (const text of bad) {
      const lint = await call(admin, '/v1/admin/games/prompts/lint', { ...good, text });
      expect(lint.status).toBe(200);
      expect(lint.body.ok, text).toBe(false);
      const refused = await call(admin, '/v1/admin/games/prompts', { ...good, text });
      expect(refused.status, text).toBe(400);
      expect(refused.body.error.code).toBe('VALIDATION_FAILED');
    }
    const stored = await b.infra
      .admin`SELECT count(*)::int AS n FROM chat.game_prompts WHERE text = ANY(${bad})`;
    expect(stored[0].n).toBe(0);
    const ok = await call(admin, '/v1/admin/games/prompts/lint', good);
    expect(ok.body).toMatchObject({ ok: true, hits: [] });
  }, 60_000);

  // Phase 27 (the flake "500 under full load"): the five-minute `chat.gamesSweep` seeds the
  // curated decks, and the seed stored `options` as a JSON string, so the list failed its
  // response schema whenever a run crossed a five-minute mark. Run the real sweep, then list.
  it('after the sweep seeds the curated decks, options are arrays and the list still answers', async () => {
    await b.app.platform.jobs.add('chat.gamesSweep', {});
    const deadline = Date.now() + 30_000;
    let seeded = 0;
    while (Date.now() < deadline) {
      const [row] = await b.infra
        .admin`SELECT count(*)::int AS n FROM chat.game_prompts WHERE seed_key IS NOT NULL`;
      seeded = row?.n ?? 0;
      if (seeded > 0) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    expect(seeded).toBeGreaterThan(0);
    const types = await b.infra.admin`SELECT DISTINCT jsonb_typeof(options) AS t
      FROM chat.game_prompts WHERE options IS NOT NULL`;
    expect(types.map((r) => r.t)).toEqual(['array']);
    for (const sort of ['skipped', 'newest']) {
      const list = await call(admin, `/v1/admin/games/prompts?sort=${sort}`, undefined, 'GET');
      expect(list.status, JSON.stringify(list.body)).toBe(200);
      const withOptions = list.body.items.filter((/** @type {any} */ p) => p.options !== null);
      for (const p of withOptions) expect(Array.isArray(p.options)).toBe(true);
    }
  }, 60_000);
});
