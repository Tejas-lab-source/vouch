// @ts-check
import { writeFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startChatStack } from './harness.js';

const TARGET_MS = 500;
const PAIRS = 6;
const GAMES_PER_PAIR = 2;

/**
 * An in-process latency measurement for game actions (k6 is not installed in CI; `load/k6/chat-games.js`
 * is provided for a real run): real Postgres and Redis, two gateways, six pairs playing Would You
 * Rather at the same time. Every invite, accept and answer is timed from emit to ack; the p95 must
 * stay under the target, and no action may fail.
 */
describe('chat games: latency (Phase 22)', () => {
  /** @type {Awaited<ReturnType<typeof startChatStack>>} */
  let stack;
  /** @type {any[]} */
  const sockets = [];

  beforeAll(async () => {
    stack = await startChatStack({
      CHAT_GAMES_ENABLED: 'true',
      CHAT_GAMES_INVITES_PER_DAY: '20',
      CHAT_GAMES_ACTIONS_PER_MINUTE: '300',
    });
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    for (const s of sockets) s.disconnect();
    await stack?.stop();
  }, HOOK_TIMEOUT_MS);

  it(`p95 of invite, accept and answer is under ${TARGET_MS} ms with ${PAIRS} pairs playing at once`, async () => {
    const pairs = [];
    for (let i = 0; i < PAIRS; i += 1) {
      const p = await stack.matchedPair();
      const sa = await stack.socketFor(stack.gatewayA, p.a);
      const sb = await stack.socketFor(stack.gatewayB, p.b);
      sockets.push(sa, sb);
      pairs.push({ ...p, sa, sb });
    }
    /** @type {number[]} */
    const times = [];
    let failures = 0;
    /** @param {any} socket @param {string} ev @param {any} payload */
    const timed = async (socket, ev, payload) => {
      const started = performance.now();
      const ack = /** @type {any} */ (await stack.ask(socket, ev, payload));
      times.push(performance.now() - started);
      if (!ack?.ok) failures += 1;
      return ack;
    };
    await Promise.all(
      pairs.map(async (p) => {
        for (let g = 0; g < GAMES_PER_PAIR; g += 1) {
          const invited = await timed(p.sa, 'game.invite', {
            conversationId: p.conversationId,
            game: 'would_you_rather',
          });
          if (!invited?.ok) return;
          const gameId = invited.game.gameId;
          const accepted = await timed(p.sb, 'game.accept', {
            conversationId: p.conversationId,
            gameId,
          });
          let view = accepted?.game;
          for (let guard = 0; view && !view.done && guard < 40; guard += 1) {
            for (const socket of [p.sa, p.sb]) {
              const reply = await timed(socket, 'game.answer', {
                conversationId: p.conversationId,
                gameId,
                action: { type: 'answer', value: 0 },
              });
              if (reply?.ok) view = reply.game;
            }
          }
        }
      }),
    );
    times.sort((a, b) => a - b);
    const at = (/** @type {number} */ q) =>
      times[Math.min(times.length - 1, Math.floor(times.length * q))] ?? 0;
    const summary = {
      actions: times.length,
      failures,
      p50Ms: Math.round(at(0.5)),
      p95Ms: Math.round(at(0.95)),
      maxMs: Math.round(times.at(-1) ?? 0),
    };
    process.stdout.write(`chat games latency: ${JSON.stringify(summary)}\n`);
    if (process.env.GAMES_PERF_OUT)
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- an operator-set output path
      await writeFile(process.env.GAMES_PERF_OUT, JSON.stringify(summary));
    expect(failures).toBe(0);
    expect(times.length).toBeGreaterThan(PAIRS * GAMES_PER_PAIR * 10);
    expect(at(0.95)).toBeLessThan(TARGET_MS);
  }, 280_000);
});
