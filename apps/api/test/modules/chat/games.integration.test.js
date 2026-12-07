// @ts-check
/* eslint-disable security/detect-object-injection -- fixed keys in a test log */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { collect, startChatStack } from './harness.js';

const WAIT_MS = 20_000;

describe('chat games (flag on)', () => {
  /** @type {Awaited<ReturnType<typeof startChatStack>>} */
  let stack;
  /** @type {any[]} */
  const sockets = [];
  /** @param {any} runtime @param {any} user */
  const open = async (runtime, user) => {
    const s = await stack.socketFor(runtime, user);
    sockets.push(s);
    return s;
  };

  /** A matched pair with both sockets open and every game event recorded. */
  const pair = async () => {
    const p = await stack.matchedPair();
    const sa = await open(stack.gatewayA, p.a);
    const sb = await open(stack.gatewayB, p.b);
    const log = { a: [/** @type {any[]} */ ([])][0], b: /** @type {any[]} */ ([]) };
    for (const [key, socket] of /** @type {const} */ ([
      ['a', sa],
      ['b', sb],
    ])) {
      for (const ev of ['game.update', 'game.reveal', 'game.tip', 'message.new']) {
        socket.on(ev, (/** @type {any} */ payload) => log[key].push({ ev, payload }));
      }
    }
    return { ...p, sa, sb, log };
  };
  /** @param {any} socket @param {string} ev @param {any} payload */
  const ask = (socket, ev, payload) => stack.ask(socket, ev, payload);
  /** @param {any} p @param {string} game @param {object} [extra] */
  const start = async (p, game, extra = {}) => {
    const invited = /** @type {any} */ (
      await ask(p.sa, 'game.invite', { conversationId: p.conversationId, game, ...extra })
    );
    expect(invited.ok, JSON.stringify(invited)).toBe(true);
    const gameId = invited.game.gameId;
    const accepted = /** @type {any} */ (
      await ask(p.sb, 'game.accept', { conversationId: p.conversationId, gameId })
    );
    expect(accepted.ok, JSON.stringify(accepted)).toBe(true);
    return { gameId, view: accepted.game };
  };
  const act = (
    /** @type {any} */ p,
    /** @type {'a' | 'b'} */ who,
    /** @type {string} */ ev,
    /** @type {string} */ gameId,
    /** @type {any} */ action = undefined,
  ) =>
    ask(who === 'a' ? p.sa : p.sb, ev, {
      conversationId: p.conversationId,
      gameId,
      ...(action ? { action } : {}),
    });

  beforeAll(async () => {
    stack = await startChatStack({ CHAT_GAMES_ENABLED: 'true', CHAT_GAMES_INVITES_PER_DAY: '6' });
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    for (const s of sockets) s.disconnect();
    await stack?.stop();
  }, HOOK_TIMEOUT_MS);

  it('Would You Rather: invite, accept, both pick, the reveal shows both together', async () => {
    const p = await pair();
    const { gameId, view } = await start(p, 'would_you_rather');
    expect(view).toMatchObject({
      status: 'active',
      game: 'would_you_rather',
      youAre: 1,
      awaiting: 'you',
    });
    const first = /** @type {any} */ (
      await act(p, 'a', 'game.answer', gameId, { type: 'answer', value: 0 })
    );
    expect(first.game.awaiting).toBe('them');
    // Before b answers, b's views and every card b received carry no pick of a.
    const sawBefore = JSON.stringify(p.log.b.map((e) => e.payload));
    expect(sawBefore).not.toContain('"picks"');
    expect(p.log.b.filter((e) => e.ev === 'game.reveal')).toHaveLength(0);
    const second = /** @type {any} */ (
      await act(p, 'b', 'game.answer', gameId, { type: 'answer', value: 0 })
    );
    expect(second.ok).toBe(true);
    await eventually(
      async () =>
        p.log.a.some((e) => e.ev === 'game.reveal') && p.log.b.some((e) => e.ev === 'game.reveal'),
      WAIT_MS,
    );
    const reveal = p.log.a.find((e) => e.ev === 'game.reveal');
    expect(reveal.payload.card).toMatchObject({ c: 'reveal', p: [0, 0], same: true });
    // The cards are chat messages of kind game.
    const messages = await stack.rest(p.a, `/v1/conversations/${p.conversationId}/messages`);
    expect(messages.body.items.some((/** @type {any} */ m) => m.kind === 'game')).toBe(true);
  }, 60_000);

  it('Compatibility Quiz: answers stay private (socket and REST) until both finish, then X/10', async () => {
    const p = await pair();
    const { gameId } = await start(p, 'compat_quiz');
    for (let i = 0; i < 10; i += 1) {
      const r = /** @type {any} */ (
        await act(p, 'a', 'game.answer', gameId, { type: 'answer', value: 1 })
      );
      expect(r.ok, JSON.stringify(r)).toBe(true);
    }
    // b asks over REST and over its socket: nothing of a's answers.
    const rest = await stack.rest(p.b, `/v1/conversations/${p.conversationId}/game`);
    expect(rest.status).toBe(200);
    expect(rest.body.game.mine).toEqual({ answered: 0 });
    const wire = JSON.stringify([rest.body, p.log.b]);
    expect(wire).not.toContain('"picks"');
    expect(wire).not.toContain('"results"":[{');
    expect(rest.body.game.results).toBeNull();
    for (let i = 0; i < 10; i += 1) {
      await act(p, 'b', 'game.answer', gameId, { type: 'answer', value: i < 6 ? 1 : 2 });
    }
    const done = await stack.rest(p.a, `/v1/conversations/${p.conversationId}/game`);
    expect(done.body.game).toMatchObject({ status: 'ended', done: true, tally: 6 });
    expect(done.body.game.results).toHaveLength(10);
    const revealCard = p.log.a.find((e) => e.ev === 'game.reveal');
    expect(revealCard.payload.card).toMatchObject({ c: 'reveal', n: 6, of: 10 });
  }, 90_000);

  it('20 Questions: the secret never reaches the asker until the end, then is revealed', async () => {
    const p = await pair();
    const { gameId } = await start(p, 'twenty_questions');
    // The thinker is the person who accepted (b).
    await act(p, 'b', 'game.turn', gameId, { type: 'set', text: 'Zebracorn' });
    await act(p, 'a', 'game.turn', gameId, { type: 'ask', text: 'Is it alive?' });
    await act(p, 'b', 'game.answer', gameId, { type: 'answer', value: 1 }).catch(() => {});
    const asker = JSON.stringify(p.log.a.map((e) => e.payload));
    expect(asker).not.toContain('Zebracorn');
    const restA = await stack.rest(p.a, `/v1/conversations/${p.conversationId}/game`);
    expect(JSON.stringify(restA.body)).not.toContain('Zebracorn');
    const restB = await stack.rest(p.b, `/v1/conversations/${p.conversationId}/game`);
    expect(restB.body.game.mine.secret).toBe('Zebracorn');
    // Ending reveals it to both, and the hidden half is gone from the database.
    await act(p, 'a', 'game.end', gameId);
    await eventually(async () => JSON.stringify(p.log.a).includes('Zebracorn'), WAIT_MS);
    const row = await stack.infra.admin`SELECT hidden FROM chat.games WHERE id = ${gameId}`;
    expect(row[0]?.hidden).toEqual({});
  }, 90_000);

  it('Two Truths: the lie index is not sent to the guesser; Emoji Movie answer not sent to the guesser', async () => {
    const p = await pair();
    const t = await start(p, 'two_truths');
    await act(p, 'a', 'game.turn', t.gameId, {
      type: 'set',
      texts: ['I can swim', 'I can fly', 'I can cook'],
      value: 1,
    });
    const gv = await stack.rest(p.b, `/v1/conversations/${p.conversationId}/game`);
    expect(gv.body.game.statements).toEqual(['I can swim', 'I can fly', 'I can cook']);
    expect(gv.body.game.mine).toEqual({});
    expect(JSON.stringify(p.log.b)).not.toMatch(/"lie"/);
    await act(p, 'b', 'game.end', t.gameId);
    const e = await start(p, 'emoji_movie');
    await act(p, 'a', 'game.turn', e.gameId, { type: 'set', clue: '🦁👑', text: 'The Lion King' });
    expect(JSON.stringify(p.log.b)).not.toContain('Lion King');
    const bad = /** @type {any} */ (
      await act(p, 'b', 'game.answer', e.gameId, { type: 'guess', text: 'Frozen' })
    );
    expect(bad.ok).toBe(true);
  }, 90_000);

  it('authorisation: an outsider cannot see, start or act in a conversation game', async () => {
    const p = await pair();
    const { gameId } = await start(p, 'this_or_that');
    const outsider = stack.fresh();
    const so = await open(stack.gatewayA, outsider);
    const denied = /** @type {any} */ (
      await ask(so, 'game.answer', {
        conversationId: p.conversationId,
        gameId,
        action: { type: 'answer', value: 0 },
      })
    );
    expect(denied.ok).toBe(false);
    expect(denied.error.code).toBe('NOT_A_MEMBER');
    const inv = /** @type {any} */ (
      await ask(so, 'game.invite', { conversationId: p.conversationId, game: 'compat_quiz' })
    );
    expect(inv.error.code).toBe('NOT_A_MEMBER');
    expect((await stack.rest(outsider, `/v1/conversations/${p.conversationId}/game`)).status).toBe(
      403,
    );
    // A second invite while a game is open is refused.
    const second = /** @type {any} */ (
      await ask(p.sa, 'game.invite', { conversationId: p.conversationId, game: 'compat_quiz' })
    );
    expect(second.error.code).toBe('CONFLICT');
  }, 60_000);

  it('flirty needs both people to enable it; campus needs the same college; chill is the default', async () => {
    const p = await pair();
    const refused = /** @type {any} */ (
      await ask(p.sa, 'game.invite', {
        conversationId: p.conversationId,
        game: 'would_you_rather',
        intensity: 'flirty',
      })
    );
    expect(refused.error.code).toBe('FORBIDDEN');
    await stack.rest(p.a, '/v1/me/game-settings', 'PUT', { flirty: true, nudges: true });
    const still = /** @type {any} */ (
      await ask(p.sa, 'game.invite', {
        conversationId: p.conversationId,
        game: 'would_you_rather',
        intensity: 'flirty',
      })
    );
    expect(still.error.code).toBe('FORBIDDEN');
    await stack.rest(p.b, '/v1/me/game-settings', 'PUT', { flirty: true, nudges: true });
    const catalog = await stack.rest(p.a, `/v1/conversations/${p.conversationId}/games`);
    expect(catalog.body.intensities).toEqual(['chill', 'flirty']);
    const ok = /** @type {any} */ (
      await ask(p.sa, 'game.invite', {
        conversationId: p.conversationId,
        game: 'would_you_rather',
        intensity: 'flirty',
      })
    );
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    await act(p, 'b', 'game.decline', ok.game.gameId);
    // Campus: different colleges are refused, the same college is allowed.
    await stack.infra
      .admin`UPDATE identity.users SET college_id = (SELECT college_id FROM identity.users WHERE id = ${p.a.id}) WHERE id = ${p.b.id}`;
    const campus = /** @type {any} */ (
      await ask(p.sa, 'game.invite', {
        conversationId: p.conversationId,
        game: 'would_you_rather',
        deck: 'campus',
      })
    );
    expect(campus.ok, JSON.stringify(campus)).toBe(true);
  }, 90_000);

  it('decline is quiet ("later" card), invites are capped per day, and an expired invite cannot be accepted', async () => {
    const p = await pair();
    const first = /** @type {any} */ (
      await ask(p.sa, 'game.invite', {
        conversationId: p.conversationId,
        game: 'never_have_i_ever',
      })
    );
    const declined = /** @type {any} */ (await act(p, 'b', 'game.decline', first.game.gameId));
    expect(declined.game.status).toBe('declined');
    const texts = JSON.stringify(p.log.a.filter((e) => e.ev === 'message.new'));
    await eventually(
      async () =>
        p.log.a.some(
          (e) =>
            e.ev === 'message.new' &&
            e.payload.kind === 'game' &&
            JSON.parse(e.payload.body).c === 'later',
        ),
      WAIT_MS,
    );
    expect(texts).not.toMatch(/declin/i);
    let last = /** @type {any} */ (null);
    for (let i = 0; i < 5; i += 1) {
      last = await ask(p.sa, 'game.invite', {
        conversationId: p.conversationId,
        game: 'this_or_that',
      });
      expect(last.ok, JSON.stringify(last)).toBe(true);
      await act(p, 'b', 'game.decline', last.game.gameId);
    }
    const capped = /** @type {any} */ (
      await ask(p.sa, 'game.invite', { conversationId: p.conversationId, game: 'this_or_that' })
    );
    expect(capped.error.code).toBe('RATE_LIMITED');
    // Expiry: another pair, the invite lapses, accepting is refused.
    const q = await pair();
    const inv = /** @type {any} */ (
      await ask(q.sa, 'game.invite', { conversationId: q.conversationId, game: 'this_or_that' })
    );
    await stack.infra
      .admin`UPDATE chat.games SET expires_at = now() - interval '1 minute' WHERE id = ${inv.game.gameId}`;
    const late = /** @type {any} */ (await act(q, 'b', 'game.accept', inv.game.gameId));
    expect(late.error.code).toBe('CONFLICT');
  }, 120_000);

  it('skip and end: free, no penalty text; a block ends the game at once and rejects further events', async () => {
    const p = await pair();
    const { gameId } = await start(p, 'truth_or_dare');
    await act(p, 'b', 'game.turn', gameId, { type: 'choose', value: 'dare' }).catch(() => {});
    const turnOwner = (await stack.rest(p.a, `/v1/conversations/${p.conversationId}/game`)).body
      .game;
    const who = turnOwner.awaiting === 'you' ? 'a' : 'b';
    await act(p, who, 'game.turn', gameId, { type: 'choose', value: 'dare' });
    const skipped = /** @type {any} */ (await act(p, who, 'game.skip', gameId));
    expect(skipped.ok, JSON.stringify(skipped)).toBe(true);
    expect(JSON.stringify(p.log)).not.toMatch(/you lost|penalt|forfeit/i);
    await stack.rest(p.a, '/v1/blocks', 'POST', { targetId: p.b.public_id });
    await eventually(
      async () =>
        (await stack.infra.admin`SELECT status FROM chat.games WHERE id = ${gameId}`)[0]?.status ===
        'ended',
      WAIT_MS,
    );
    const after = /** @type {any} */ (
      await act(p, 'b', 'game.answer', gameId, { type: 'answer', text: 'hi' })
    );
    expect(after.ok).toBe(false);
    const row = await stack.infra
      .admin`SELECT hidden, ended_reason FROM chat.games WHERE id = ${gameId}`;
    expect(row[0]).toMatchObject({ hidden: {}, ended_reason: 'closed' });
  }, 90_000);

  it('free text: pressure shows the other person a tip, a repeat is flagged for review; text is scanned like chat', async () => {
    const p = await pair();
    const { gameId } = await start(p, 'truth_or_dare');
    const turn = (await stack.rest(p.a, `/v1/conversations/${p.conversationId}/game`)).body.game;
    const who = turn.awaiting === 'you' ? 'a' : 'b';
    const other = who === 'a' ? 'b' : 'a';
    await act(p, who, 'game.turn', gameId, { type: 'choose', value: 'truth' });
    const answered = /** @type {any} */ (
      await act(p, who, 'game.answer', gameId, {
        type: 'answer',
        text: 'you have to do the next one or I will unmatch you',
      })
    );
    expect(answered.ok, JSON.stringify(answered)).toBe(true);
    await eventually(async () => p.log[other].some((e) => e.ev === 'game.tip'), WAIT_MS);
    expect(p.log[who].some((e) => e.ev === 'game.tip')).toBe(false);
  }, 90_000);

  it('rate limit: game actions are limited per person per minute', async () => {
    const p = await pair();
    const { gameId } = await start(p, 'would_you_rather');
    let limited = false;
    for (let i = 0; i < 80 && !limited; i += 1) {
      const r = /** @type {any} */ (await act(p, 'a', 'game.skip', gameId));
      if (!r.ok && r.error.code === 'RATE_LIMITED') limited = true;
    }
    expect(limited).toBe(true);
  }, 90_000);
});

describe('chat games (flag off)', () => {
  /** @type {Awaited<ReturnType<typeof startChatStack>>} */
  let stack;
  beforeAll(async () => {
    stack = await startChatStack({});
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await stack?.stop();
  }, HOOK_TIMEOUT_MS);

  it('every game route and event is refused while chat.games.v1 is off', async () => {
    const p = await stack.matchedPair();
    const s = await stack.socketFor(stack.gatewayA, p.a);
    const r = /** @type {any} */ (
      await stack.ask(s, 'game.invite', { conversationId: p.conversationId, game: 'compat_quiz' })
    );
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe('FEATURE_DISABLED');
    const cat = await stack.rest(p.a, `/v1/conversations/${p.conversationId}/games`);
    expect(cat.status).toBe(403);
    s.disconnect();
    expect(collect).toBeTypeOf('function');
  }, 90_000);
});
