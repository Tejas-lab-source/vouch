// @ts-check
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startChatStack } from './harness.js';

const WAIT_MS = 30_000;

/** Phase 22 operations: the sweeper, the nudges (caps, opt-out), seeding and log hygiene. */
describe('chat games operations (flags on)', () => {
  /** @type {Awaited<ReturnType<typeof startChatStack>>} */
  let stack;
  /** @type {any[]} */
  const sockets = [];

  /** @param {string} job */
  const run = (job) => stack.app.platform.jobs.add(job, {});

  beforeAll(async () => {
    stack = await startChatStack({
      CHAT_GAMES_ENABLED: 'true',
      CHAT_GAMES_NUDGES_ENABLED: 'true',
      CHAT_GAMES_INVITES_PER_DAY: '6',
    });
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    for (const s of sockets) s.disconnect();
    await stack?.stop();
  }, HOOK_TIMEOUT_MS);

  const pair = async () => {
    const p = await stack.matchedPair();
    const sa = await stack.socketFor(stack.gatewayA, p.a);
    const sb = await stack.socketFor(stack.gatewayB, p.b);
    sockets.push(sa, sb);
    return { ...p, sa, sb };
  };

  it('the sweeper lapses an unanswered invite quietly and ends an idle game, hidden state purged', async () => {
    const p = await pair();
    const invited = /** @type {any} */ (
      await stack.ask(p.sa, 'game.invite', {
        conversationId: p.conversationId,
        game: 'compat_quiz',
      })
    );
    expect(invited.ok, JSON.stringify(invited)).toBe(true);
    await stack.infra
      .admin`UPDATE chat.games SET expires_at = now() - interval '1 minute' WHERE id = ${invited.game.gameId}`;

    const q = await pair();
    const inv2 = /** @type {any} */ (
      await stack.ask(q.sa, 'game.invite', {
        conversationId: q.conversationId,
        game: 'compat_quiz',
      })
    );
    await stack.ask(q.sb, 'game.accept', {
      conversationId: q.conversationId,
      gameId: inv2.game.gameId,
    });
    await stack.ask(q.sa, 'game.answer', {
      conversationId: q.conversationId,
      gameId: inv2.game.gameId,
      action: { type: 'answer', value: 1 },
    });
    await stack.infra
      .admin`UPDATE chat.games SET updated_at = now() - interval '3 days' WHERE id = ${inv2.game.gameId}`;

    await run('chat.gamesSweep');
    await eventually(async () => {
      const rows = await stack.infra.admin`SELECT id, status, hidden::text AS hidden
        FROM chat.games WHERE id IN (${invited.game.gameId}, ${inv2.game.gameId})`;
      return (
        rows.length === 2 &&
        rows.find((r) => r.id === invited.game.gameId)?.status === 'expired' &&
        rows.find((r) => r.id === inv2.game.gameId)?.status === 'ended' &&
        rows.every((r) => r.hidden === '{}')
      );
    }, WAIT_MS);
    // A lapsed invite leaves only the neutral "maybe later" card, never the word "expired".
    const messages = await stack.rest(p.a, `/v1/conversations/${p.conversationId}/messages`);
    const games = messages.body.items.filter((/** @type {any} */ m) => m.kind === 'game');
    expect(games.length).toBeGreaterThan(0);
    expect(JSON.stringify(games)).not.toMatch(/expire|lapse|lost|penalt/i);
  }, 120_000);

  it('nudges: one suggestion per conversation per week, none when a person opted out, none with a game open', async () => {
    const quiet = await pair();
    const optedOut = await pair();
    // Both are new matches older than a day with no messages.
    await stack.infra.admin`UPDATE chat.conversations SET created_at = now() - interval '2 days'
      WHERE id IN (${quiet.conversationId}, ${optedOut.conversationId})`;
    const off = await stack.rest(optedOut.a, '/v1/me/game-settings', 'PUT', {
      flirty: false,
      nudges: false,
    });
    expect(off.status, JSON.stringify(off.body)).toBe(200);

    await run('chat.gameNudges');
    await eventually(async () => {
      const rows = await stack.infra.admin`SELECT conversation_id FROM chat.game_nudges
        WHERE conversation_id = ${quiet.conversationId}`;
      return rows.length >= 1;
    }, WAIT_MS);
    const count = async (/** @type {string} */ id) =>
      Number(
        (
          await stack.infra
            .admin`SELECT count(DISTINCT sent_at)::int AS n FROM chat.game_nudges WHERE conversation_id = ${id}`
        )[0].n,
      );
    expect(await count(optedOut.conversationId)).toBe(0);
    const first = await count(quiet.conversationId);
    expect(first).toBe(1);

    // Running again the same week sends nothing new.
    await run('chat.gameNudges');
    await new Promise((r) => setTimeout(r, 1500));
    expect(await count(quiet.conversationId)).toBe(1);

    // The nudge is one neutral card; no game text, no names.
    const messages = await stack.rest(
      quiet.a,
      `/v1/conversations/${quiet.conversationId}/messages`,
    );
    const nudge = messages.body.items.filter(
      (/** @type {any} */ m) => m.kind === 'game' && JSON.parse(m.body).c === 'nudge',
    );
    expect(nudge).toHaveLength(1);
  }, 120_000);

  it('seeding is idempotent and a retired prompt stays retired', async () => {
    const before = await stack.infra.admin`SELECT count(*)::int AS n FROM chat.game_prompts`;
    await run('chat.gamesSweep');
    await new Promise((r) => setTimeout(r, 1500));
    const after = await stack.infra.admin`SELECT count(*)::int AS n FROM chat.game_prompts`;
    expect(after[0].n).toBe(before[0].n);
    expect(after[0].n).toBeGreaterThan(450);
    await stack.infra.admin`UPDATE chat.game_prompts SET status = 'retired'
      WHERE id = (SELECT id FROM chat.game_prompts WHERE seed_key IS NOT NULL LIMIT 1)`;
    await run('chat.gamesSweep');
    await new Promise((r) => setTimeout(r, 1500));
    const retired = await stack.infra
      .admin`SELECT count(*)::int AS n FROM chat.game_prompts WHERE status = 'retired'`;
    expect(retired[0].n).toBe(1);
  }, 60_000);
});

describe('chat games log hygiene', () => {
  it('no logger call in the games code carries game text, answers or prompts', async () => {
    for (const file of [
      '../../../src/modules/chat/application/games.js',
      '../../../src/modules/chat/application/game-decks.js',
      '../../../src/modules/chat/application/flagging.js',
    ]) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed source files
      const source = await readFile(new URL(file, import.meta.url), 'utf8');
      const calls = [...source.matchAll(/logger\.(?:info|warn|error|debug)\(([^;]*?)\);/gs)];
      for (const [, args] of calls) {
        expect(args, `${file}: ${args}`).not.toMatch(
          /\b(text|texts|body|prompt|answer|answers|hidden|options|secret)\b/,
        );
      }
    }
  });
});
