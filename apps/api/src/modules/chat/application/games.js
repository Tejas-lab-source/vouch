// @ts-check
/* eslint-disable security/detect-object-injection -- lookups use the fixed game table and validated indexes */
import { randomUUID } from 'node:crypto';
import { gameEnded, gameNudge, gameStarted, messageCreated, ServiceError } from '@vouch/contracts';
import { GAME_LIMITS, GAMES } from '../domain/games/catalog.js';
import { act as engineAct, begin, GameError, pickPrompt } from '../domain/games/engine.js';
import { isPressure } from '../domain/games/pressure.js';
import { gameView } from '../domain/games/view.js';
import { MESSAGE_FILTERS } from './filters.js';
import { flagPressure, flagTexts } from './flagging.js';
import { messageView, otherMember } from './views.js';

const DAY_MS = 86_400_000;
const POOL_TTL_MS = 15_000;
const MINUTE_MS = 60_000;
const SWEEP_BATCH = 200;

/** @typedef {import('../adapters/pg/game-stores.js').GameRecord} GameRecord */

const DESCRIPTIONS = /** @type {Record<string, string>} */ ({
  truth_or_dare: 'Truths and in-chat dares, taking turns.',
  would_you_rather: 'Pick one, then see both picks together.',
  this_or_that: 'Quick rounds, then how often you agreed.',
  two_truths: 'Write three statements, one a lie. Guess theirs.',
  compat_quiz: 'Ten private questions. How many did you match?',
  never_have_i_ever: 'Light statements. Admit it or not.',
  emoji_movie: 'Hint a movie with emoji only.',
  twenty_questions: 'Think of something. They ask yes or no.',
  guess_my_answer: 'Guess what the other person picked.',
});

/** Free text in an action (all of it is moderated like a chat message). @param {Record<string, any>} a @returns {string[]} */
const textsOf = (a) => [
  ...(typeof a.text === 'string' ? [a.text] : []),
  ...(Array.isArray(a.texts)
    ? a.texts.filter((/** @type {unknown} */ t) => typeof t === 'string')
    : []),
];

/**
 * Chat games (ADRs 0095 to 0102): invite and consent, the turn flow, the cards in the chat,
 * moderation of free text, the weekly nudges and the sweeper. The rules of each game are in
 * `domain/games/engine.js`; this layer holds the state, the locks and the people.
 * @param {import('../ports.js').ChatDeps & {
 *   games: import('../ports.js').GamesConfig,
 *   memberConversation: (id: string, userId: string) => Promise<import('../ports.js').ConversationRecord>,
 *   publicIdsOf: (ids: readonly string[]) => Promise<Map<string, string>>,
 * }} deps
 */
export function makeGames(deps) {
  const {
    uow,
    read,
    sockets,
    rateLimiter,
    pipelines,
    identity,
    safety,
    clock,
    newId,
    logger,
    metrics,
  } = deps;
  const { memberConversation, publicIdsOf, games: cfg } = deps;
  const seedRows = async () => (await import('../domain/games/seed/index.js')).buildSeedPrompts();

  /** @type {Map<string, { at: number, rows: any[] }>} */
  const poolCache = new Map();
  let seeded = false;

  /** Inserts the curated decks that are missing (idempotent; a retired prompt stays retired). */
  async function ensureSeeded() {
    if (seeded) return;
    const rows = await seedRows();
    const have = await read((stores) => stores.gamePrompts.seededCount());
    if (have < rows.length) {
      await uow.run(({ stores }) =>
        stores.gamePrompts.seed(
          rows.map((r) => ({
            id: newId(),
            seedKey: r.seedKey,
            game: r.game,
            kind: r.kind,
            intensity: r.intensity,
            deck: r.deck,
            lang: r.lang,
            text: r.text,
            options: r.options,
          })),
        ),
      );
    }
    seeded = true;
  }

  /**
   * The prompts a game draws from, cached for a few seconds so a retired prompt stops being
   * served almost at once. Campus: the college's own prompts if it has any of that kind, else the
   * generic templates, then the general deck to top up.
   * @param {import('../ports.js').ChatStores} stores @param {GameRecord} g @param {string | null} collegeId
   */
  async function poolOf(stores, g, collegeId) {
    const key = `${g.game}|${g.intensity}|${g.lang}|${g.deck}|${collegeId ?? ''}`;
    const hit = poolCache.get(key);
    let rows = hit && clock.now().getTime() - hit.at < POOL_TTL_MS ? hit.rows : null;
    if (!rows) {
      rows = await stores.gamePrompts.pool({
        game: g.game,
        intensity: g.intensity,
        lang: g.lang,
        collegeId,
        campus: g.deck === 'campus',
      });
      if (poolCache.size > 200) poolCache.clear();
      poolCache.set(key, { at: clock.now().getTime(), rows });
    }
    const general = rows.filter((r) => r.deck === 'general');
    const campus = rows.filter((r) => r.deck === 'campus');
    const prefer = (/** @type {string} */ kind) => {
      const own = campus.filter((r) => r.kind === kind && r.collegeId !== null);
      return own.length > 0 ? own : campus.filter((r) => r.kind === kind);
    };
    const primary =
      g.deck === 'campus' ? ['truth', 'dare', 'pair', 'quiz', 'statement'].flatMap(prefer) : [];
    const toPrompt = (/** @type {any} */ r) => ({
      id: r.id,
      kind: r.kind,
      text: r.text,
      ...(r.options ? { options: r.options } : {}),
    });
    const first = primary.map(toPrompt);
    const second = general.map(toPrompt);
    return {
      draw: (
        /** @type {readonly string[]} */ kinds,
        /** @type {string} */ seed,
        /** @type {readonly string[]} */ used,
      ) => pickPrompt(first, kinds, seed, used) ?? pickPrompt(second, kinds, seed, used),
    };
  }

  /** @param {unknown} e */
  const asServiceError = (e) => {
    if (e instanceof GameError) {
      if (e.code === 'INVALID_ACTION') return new ServiceError('VALIDATION_FAILED');
      return new ServiceError('CONFLICT');
    }
    return e;
  };

  /** @param {string} userId */
  async function requireEnabled(userId) {
    if (!(await cfg.enabled(userId))) throw new ServiceError('FEATURE_DISABLED');
  }

  /**
   * Both people can still play: the conversation is open, they are not blocked from each other
   * or banned, and both accounts are active.
   * @param {import('../ports.js').ConversationRecord} conversation @param {string} me
   */
  async function requirePlayable(conversation, me) {
    if (conversation.closedAt) throw new ServiceError('CONVERSATION_CLOSED');
    const other = otherMember(conversation, me);
    const [blocked, banned, users] = await Promise.all([
      safety.blockPolicy.isBlocked(me, other),
      safety.bannedAmong([me, other]),
      identity.getUsersByIds([me, other]),
    ]);
    if (blocked || banned.size > 0) throw new ServiceError('FORBIDDEN');
    if (users.length !== 2 || users.some((u) => u.status !== 'active'))
      throw new ServiceError('FORBIDDEN');
    return { other, users: /** @type {any[]} */ (users) };
  }

  /**
   * Emits the post-commit socket traffic: the cards as chat messages, each player's own view,
   * reveals and the pressure tip.
   * @param {{ conversation: import('../ports.js').ConversationRecord, game: GameRecord, messages: import('../ports.js').MessageRecord[], tipTo?: string | null }} r
   */
  async function publish({ conversation, game, messages, tipTo = null }) {
    const ids = await publicIdsOf([conversation.userLow, conversation.userHigh]);
    for (const m of messages) {
      const payload = messageView(m, ids);
      sockets.emitToUser(conversation.userLow, 'message.new', payload);
      sockets.emitToUser(conversation.userHigh, 'message.new', payload);
      let card = null;
      try {
        card = JSON.parse(m.body);
      } catch {
        card = null;
      }
      if (card?.c === 'reveal') {
        for (const u of [conversation.userLow, conversation.userHigh]) {
          sockets.emitToUser(u, 'game.reveal', {
            conversationId: conversation.id,
            gameId: game.id,
            card,
          });
        }
      }
    }
    for (const u of [game.inviterId, game.inviteeId]) {
      sockets.emitToUser(u, 'game.update', { game: gameView(game, u) });
    }
    if (tipTo) {
      sockets.emitToUser(tipTo, 'game.tip', {
        conversationId: conversation.id,
        gameId: game.id,
        tip: 'skip_or_end',
      });
    }
  }

  /**
   * Posts cards as `game` chat messages under the conversation lock. They take a seq but do not
   * count as a reply for the "both replied" milestone.
   * @param {import('../ports.js').ChatStores} stores
   * @param {import('../ports.js').ConversationRecord} conversation
   * @param {GameRecord} game @param {string} senderId @param {Record<string, any>[]} cards
   */
  async function postCards(stores, conversation, game, senderId, cards) {
    /** @type {import('../ports.js').MessageRecord[]} */
    const out = [];
    for (const card of cards) {
      const seq = await stores.conversations.nextSeq(conversation.id);
      const body = JSON.stringify({ gid: game.id, g: game.game, ...card });
      /** @type {import('../ports.js').MessageRecord} */
      const record = {
        conversationId: conversation.id,
        seq,
        senderId,
        clientMsgId: randomUUID(),
        kind: 'game',
        body: body.length > 1000 ? JSON.stringify({ gid: game.id, g: game.game, c: card.c }) : body,
        createdAt: clock.now(),
      };
      await stores.messages.insert(record);
      out.push(record);
    }
    return out;
  }

  /**
   * Free text goes through the same checks as a chat message (length, links, blocks), and the
   * same scanning rules afterwards. A refusal rejects the action.
   * @param {import('../ports.js').ConversationRecord} conversation @param {string} me @param {string} recipient @param {string[]} texts
   */
  async function checkTexts(conversation, me, recipient, texts) {
    for (const body of texts) {
      const verdicts = await pipelines.collect(MESSAGE_FILTERS, {
        conversationId: conversation.id,
        senderId: me,
        recipientId: recipient,
        kind: 'text',
        body,
      });
      if (verdicts.length === 0) throw new Error(`${MESSAGE_FILTERS} returned no verdict`);
      const refusal = verdicts.map((v) => v.value).find((v) => v.allow === false);
      if (refusal)
        throw new ServiceError(refusal.code, refusal.reason ? { message: refusal.reason } : {});
    }
  }

  /**
   * @param {(e: any, p: unknown) => Promise<unknown>} emit
   * @param {GameRecord} g @param {'completed' | 'ended' | 'closed' | 'expired' | 'declined'} reason
   */
  const emitEnded = (emit, g, reason) => {
    metrics.count(
      'vouch_chat_games_ended_total',
      'Chat games that ended, by game and reason (no people, no text).',
      { game: g.game, reason },
      1,
    );
    return emit(gameEnded, {
      gameId: g.id,
      conversationId: g.conversationId,
      game: g.game,
      reason,
      rounds: Number(g.state?.round ?? g.roundsDone ?? 0),
      at: clock.now().toISOString(),
    });
  };

  // ---- Reads ----------------------------------------------------------------------------------

  /** `GET /v1/conversations/{id}/game`: the open game, or the latest one so a decline shows. */
  async function getGame(/** @type {{ id: string }} */ input, /** @type {any} */ ctx) {
    const me = /** @type {string} */ (ctx.actor?.userId);
    await memberConversation(input.id, me);
    const g = await read(
      async (stores) =>
        (await stores.games.open(input.id)) ?? (await stores.games.latest(input.id)),
    );
    return { game: g ? gameView(g, me) : null };
  }

  /** Which intensities and decks this pair may use right now. @param {import('../ports.js').ConversationRecord} conversation @param {string} me */
  async function allowances(conversation, me) {
    const other = otherMember(conversation, me);
    const [settings, users] = await Promise.all([
      read((stores) => stores.gameSettings.get([me, other])),
      identity.getUsersByIds([me, other]),
    ]);
    const flirty = settings.get(me)?.flirty === true && settings.get(other)?.flirty === true;
    const mine = users.find((u) => u.id === me);
    const theirs = users.find((u) => u.id === other);
    const collegeId = /** @type {any} */ (mine)?.collegeId ?? null;
    const campus = collegeId !== null && collegeId === /** @type {any} */ (theirs)?.collegeId;
    return { flirty, campus, collegeId };
  }

  /** `GET /v1/conversations/{id}/games`. */
  async function getCatalog(/** @type {{ id: string }} */ input, /** @type {any} */ ctx) {
    const me = /** @type {string} */ (ctx.actor?.userId);
    await requireEnabled(me);
    const conversation = await memberConversation(input.id, me);
    const a = await allowances(conversation, me);
    const used = await read((stores) =>
      stores.games.countInvitesSince(conversation.id, new Date(clock.now().getTime() - DAY_MS)),
    );
    return {
      games: Object.entries(GAMES).map(([id, g]) => ({
        id,
        rounds: g.rounds,
        description: DESCRIPTIONS[id] ?? '',
      })),
      intensities: a.flirty ? ['chill', 'flirty'] : ['chill'],
      decks: a.campus ? ['general', 'campus'] : ['general'],
      languages: ['en', 'hi', 'hinglish'],
      invitesLeftToday: Math.max(0, cfg.invitesPerDay - used),
    };
  }

  // ---- Invite, accept, decline ----------------------------------------------------------------

  /**
   * `game.invite`. One open game per conversation, a daily cap per conversation, Flirty only when
   * both people turned it on, Campus only for two people of the same college.
   * @param {{ conversationId?: string, id?: string, game: string, intensity?: 'chill' | 'flirty', deck?: 'general' | 'campus', lang?: 'en' | 'hi' | 'hinglish' }} input @param {any} ctx
   */
  async function invite(input, ctx) {
    const me = /** @type {string} */ (ctx.actor?.userId);
    const conversationId = /** @type {string} */ (input.conversationId ?? input.id);
    await requireEnabled(me);
    await rateLimiter.hit([{ key: `chat:game:invite:${me}`, max: 20, windowMs: MINUTE_MS }]);
    const conversation = await memberConversation(conversationId, me);
    const { other } = await requirePlayable(conversation, me);
    if (!Object.hasOwn(GAMES, input.game)) throw new ServiceError('VALIDATION_FAILED');
    const intensity = input.intensity ?? 'chill';
    const deck = input.deck ?? 'general';
    const allowed = await allowances(conversation, me);
    if (intensity === 'flirty' && !allowed.flirty) throw new ServiceError('FORBIDDEN');
    if (deck === 'campus' && !allowed.campus) throw new ServiceError('FORBIDDEN');
    await ensureSeeded();
    const recipientOnline = await deps.presence.isOnline(other).catch(() => false);
    const now = clock.now();
    const result = await uow.run(async ({ stores, emit }) => {
      const locked = await stores.conversations.findForUpdate(conversation.id);
      if (!locked || locked.closedAt) throw new ServiceError('CONVERSATION_CLOSED');
      const open = await stores.games.openForUpdate(conversation.id);
      if (open) {
        const lapsed = open.status === 'invited' && open.expiresAt && open.expiresAt <= now;
        if (!lapsed) throw new ServiceError('CONFLICT');
        await stores.games.save(open.id, {
          status: 'expired',
          state: open.state,
          hidden: {},
          endedReason: 'expired',
          endedAt: now,
          at: now,
        });
        await emitEnded(emit, open, 'expired');
      }
      const used = await stores.games.countInvitesSince(
        conversation.id,
        new Date(now.getTime() - DAY_MS),
      );
      if (used >= cfg.invitesPerDay) throw new ServiceError('RATE_LIMITED');
      /** @type {GameRecord} */
      const game = {
        id: newId(),
        conversationId: conversation.id,
        game: input.game,
        intensity,
        deck,
        lang: input.lang ?? 'en',
        inviterId: me,
        inviteeId: other,
        status: 'invited',
        state: { g: input.game, seed: randomUUID(), intensity, deck, lang: input.lang ?? 'en' },
        hidden: {},
        endedReason: null,
        roundsDone: 0,
        createdAt: now,
        expiresAt: new Date(now.getTime() + cfg.inviteTtlHours * 3_600_000),
        acceptedAt: null,
        updatedAt: now,
        endedAt: null,
      };
      await stores.games.insert(game);
      metrics.count(
        'vouch_chat_game_invites_total',
        'Game invites sent, by game.',
        { game: game.game },
        1,
      );
      const messages = await postCards(stores, conversation, game, me, [
        { c: 'invite', u: 0, i: intensity, d: deck },
      ]);
      if (!recipientOnline) {
        await emit(messageCreated, {
          conversationId: conversation.id,
          seq: /** @type {any} */ (messages[0]).seq,
          senderId: me,
          recipientId: other,
          kind: 'game',
          createdAt: now.toISOString(),
        });
      }
      return { game, messages };
    });
    await publish({ conversation, ...result });
    return { game: gameView(result.game, me) };
  }

  /**
   * Locks the conversation and its open game for a decision or an action.
   * @template T
   * @param {{ conversation: import('../ports.js').ConversationRecord, gameId?: string | null, fn: (c: { stores: import('../ports.js').ChatStores, emit: (e: any, p: unknown) => Promise<unknown>, game: GameRecord }) => Promise<T> }} input
   */
  const withOpenGame = ({ conversation, gameId, fn }) =>
    uow.run(async ({ stores, emit }) => {
      const locked = await stores.conversations.findForUpdate(conversation.id);
      if (!locked || locked.closedAt) throw new ServiceError('CONVERSATION_CLOSED');
      const game = await stores.games.openForUpdate(conversation.id);
      if (!game || (gameId && game.id !== gameId)) throw new ServiceError('NOT_FOUND');
      return fn({ stores, emit, game });
    });

  /** @param {{ conversationId?: string, id?: string, gameId?: string }} input @param {any} ctx */
  async function accept(input, ctx) {
    const me = /** @type {string} */ (ctx.actor?.userId);
    const conversationId = /** @type {string} */ (input.conversationId ?? input.id);
    await requireEnabled(me);
    await rateLimiter.hit([
      { key: `chat:game:${me}`, max: cfg.actionsPerMinute, windowMs: MINUTE_MS },
    ]);
    const conversation = await memberConversation(conversationId, me);
    const { users } = await requirePlayable(conversation, me);
    await ensureSeeded();
    const now = clock.now();
    const collegeId = users.find((u) => u.id === me)?.collegeId ?? null;
    const result = await withOpenGame({
      conversation,
      gameId: input.gameId,
      fn: async ({ stores, emit, game }) => {
        if (game.status !== 'invited' || game.inviteeId !== me)
          throw new ServiceError(game.inviteeId === me ? 'CONFLICT' : 'FORBIDDEN');
        if (game.expiresAt && game.expiresAt <= now) {
          await stores.games.save(game.id, {
            status: 'expired',
            state: game.state,
            hidden: {},
            endedReason: 'expired',
            endedAt: now,
            at: now,
          });
          await emitEnded(emit, game, 'expired');
          throw new ServiceError('CONFLICT');
        }
        // The invite is re-checked at accept: both still allow Flirty, both still in the college.
        if (game.intensity === 'flirty' || game.deck === 'campus') {
          const s = await stores.gameSettings.get([game.inviterId, game.inviteeId]);
          if (
            game.intensity === 'flirty' &&
            !(s.get(game.inviterId)?.flirty && s.get(game.inviteeId)?.flirty)
          )
            throw new ServiceError('FORBIDDEN');
          const other = users.find((u) => u.id !== me);
          if (game.deck === 'campus' && (collegeId === null || collegeId !== other?.collegeId))
            throw new ServiceError('FORBIDDEN');
        }
        const io = await poolOf(stores, game, game.deck === 'campus' ? collegeId : null);
        let step;
        try {
          step = begin({ state: game.state, hidden: game.hidden }, io);
        } catch (e) {
          throw asServiceError(e);
        }
        const active = {
          ...game,
          status: /** @type {const} */ ('active'),
          state: step.state,
          hidden: step.hidden,
          acceptedAt: now,
          expiresAt: null,
          updatedAt: now,
        };
        await stores.games.save(game.id, {
          status: 'active',
          state: step.state,
          hidden: step.hidden,
          acceptedAt: now,
          expiresAt: null,
          at: now,
        });
        await stores.gamePrompts.bump(step.shown, step.skipped);
        const messages = await postCards(stores, conversation, active, me, step.cards);
        metrics.count(
          'vouch_chat_games_started_total',
          'Chat games started (invite accepted), by game.',
          { game: game.game },
          1,
        );
        await emit(gameStarted, {
          gameId: game.id,
          conversationId: conversation.id,
          game: game.game,
          intensity: game.intensity,
          deck: game.deck,
          userA: game.inviterId,
          userB: game.inviteeId,
          at: now.toISOString(),
        });
        return { game: active, messages };
      },
    });
    await publish({ conversation, ...result });
    return { game: gameView(result.game, me) };
  }

  /** Decline: quiet and friendly. The other person only sees "Maybe later". @param {{ conversationId?: string, id?: string, gameId?: string }} input @param {any} ctx */
  async function decline(input, ctx) {
    const me = /** @type {string} */ (ctx.actor?.userId);
    const conversationId = /** @type {string} */ (input.conversationId ?? input.id);
    await requireEnabled(me);
    await rateLimiter.hit([
      { key: `chat:game:${me}`, max: cfg.actionsPerMinute, windowMs: MINUTE_MS },
    ]);
    const conversation = await memberConversation(conversationId, me);
    const now = clock.now();
    const result = await withOpenGame({
      conversation,
      gameId: input.gameId,
      fn: async ({ stores, emit, game }) => {
        if (game.status !== 'invited') throw new ServiceError('CONFLICT');
        if (game.inviteeId !== me) throw new ServiceError('FORBIDDEN');
        const done = {
          ...game,
          status: /** @type {const} */ ('declined'),
          hidden: {},
          endedAt: now,
          updatedAt: now,
        };
        await stores.games.save(game.id, {
          status: 'declined',
          state: game.state,
          hidden: {},
          endedAt: now,
          at: now,
        });
        const messages = await postCards(stores, conversation, done, me, [{ c: 'later' }]);
        await emitEnded(emit, game, 'declined');
        return { game: done, messages };
      },
    });
    await publish({ conversation, ...result });
    return { game: gameView(result.game, me) };
  }

  // ---- Turns ----------------------------------------------------------------------------------

  /**
   * `game.turn`, `game.answer`, `game.skip` and `game.end` (and their REST fallbacks): one action
   * under the conversation lock. Free text is checked like a chat message first, then scanned.
   * @param {{ conversationId?: string, id?: string, gameId?: string, action: Record<string, any> }} input @param {any} ctx
   */
  async function act(input, ctx) {
    const me = /** @type {string} */ (ctx.actor?.userId);
    const conversationId = /** @type {string} */ (input.conversationId ?? input.id);
    await requireEnabled(me);
    if (input.action?.type === 'skip')
      metrics.count('vouch_chat_game_skips_total', 'Skips of a game prompt or round.', {}, 1);
    await rateLimiter.hit([
      { key: `chat:game:${me}`, max: cfg.actionsPerMinute, windowMs: MINUTE_MS },
    ]);
    const conversation = await memberConversation(conversationId, me);
    const ending = input.action.type === 'end';
    // Ending is always allowed, even if the pair can no longer play: nobody is ever stuck in a game.
    const { other, users } = ending
      ? { other: otherMember(conversation, me), users: /** @type {any[]} */ ([]) }
      : await requirePlayable(conversation, me);
    const texts = textsOf(input.action);
    if (texts.length > 0) await checkTexts(conversation, me, other, texts);
    const now = clock.now();
    const collegeId = users.find((u) => u.id === me)?.collegeId ?? null;
    let tipTo = /** @type {string | null} */ (null);
    const result = await withOpenGame({
      conversation,
      gameId: input.gameId,
      fn: async ({ stores, emit, game }) => {
        if (game.inviterId !== me && game.inviteeId !== me) throw new ServiceError('NOT_A_MEMBER');
        const slot = game.inviterId === me ? 0 : 1;
        if (game.status === 'invited') {
          // Only "end" applies to an invite: the person who sent it takes it back.
          if (!ending) throw new ServiceError('CONFLICT');
          const done = {
            ...game,
            status: /** @type {const} */ ('ended'),
            endedReason: 'ended',
            hidden: {},
            endedAt: now,
            updatedAt: now,
          };
          await stores.games.save(game.id, {
            status: 'ended',
            state: game.state,
            hidden: {},
            endedReason: 'ended',
            endedAt: now,
            at: now,
          });
          const messages = await postCards(stores, conversation, done, me, [
            { c: 'end', why: 'ended' },
          ]);
          await emitEnded(emit, game, 'ended');
          return { game: done, messages };
        }
        const io = await poolOf(stores, game, game.deck === 'campus' ? collegeId : null);
        let step;
        try {
          step = actWith({ state: game.state, hidden: game.hidden }, input.action, slot, io);
        } catch (e) {
          throw asServiceError(e);
        }
        const ended = step.ended;
        if (!ended && texts.some(isPressure)) {
          // A pushy message ("do it or I'll unmatch"): the other person is told they can skip or
          // end; a second one is flagged for review. The text itself is not blocked.
          const pressure = [...(step.state.pressure ?? [0, 0])];
          pressure[slot] = (pressure[slot] ?? 0) + 1;
          step.state.pressure = pressure;
          tipTo = other;
        } else if (ended && texts.some(isPressure)) tipTo = other;
        const next = {
          ...game,
          status: ended ? /** @type {const} */ ('ended') : /** @type {const} */ ('active'),
          state: step.state,
          hidden: step.hidden,
          endedReason: ended ? ended.reason : null,
          endedAt: ended ? now : null,
          roundsDone: Number(step.state.round ?? 0),
          updatedAt: now,
        };
        await stores.games.save(game.id, {
          status: next.status,
          state: next.state,
          hidden: next.hidden,
          endedReason: next.endedReason,
          endedAt: next.endedAt,
          roundsDone: next.roundsDone,
          at: now,
        });
        await stores.gamePrompts.bump(step.shown, step.skipped);
        const messages = await postCards(stores, conversation, next, me, step.cards);
        const flagSeq = messages.at(-1)?.seq;
        if (flagSeq !== undefined && texts.length > 0) {
          await flagTexts({
            stores,
            emit,
            conversationId: conversation.id,
            seq: flagSeq,
            senderId: me,
            recipientId: other,
            at: now,
            texts,
          });
          if (tipTo && (step.state.pressure?.[slot] ?? 0) >= 2) {
            await flagPressure({
              stores,
              emit,
              conversationId: conversation.id,
              seq: flagSeq,
              senderId: me,
              recipientId: other,
              at: now,
              text: texts.find(isPressure) ?? texts[0] ?? '',
            });
          }
        }
        if (ended)
          await emitEnded(emit, game, ended.reason === 'completed' ? 'completed' : 'ended');
        return { game: next, messages };
      },
    });
    await publish({ conversation, ...result, tipTo });
    return { game: gameView(result.game, me) };
  }

  /** @param {Record<string, any>} game @param {Record<string, any>} action @param {number} slot @param {{ draw: any }} io */
  const actWith = (game, action, slot, io) =>
    engineAct(/** @type {any} */ (game), /** @type {any} */ (action), slot, io);

  const skip = (/** @type {any} */ input, /** @type {any} */ ctx) =>
    act({ ...input, action: { type: 'skip' } }, ctx);
  const end = (/** @type {any} */ input, /** @type {any} */ ctx) =>
    act({ ...input, action: { type: 'end' } }, ctx);

  // ---- Settings -------------------------------------------------------------------------------

  const getSettings = async (/** @type {unknown} */ _input, /** @type {any} */ ctx) => {
    const me = /** @type {string} */ (ctx.actor?.userId);
    const s = (await read((stores) => stores.gameSettings.get([me]))).get(me);
    return { flirty: s?.flirty ?? false, nudges: s?.nudges ?? true };
  };
  const putSettings = async (
    /** @type {{ flirty: boolean, nudges: boolean }} */ input,
    /** @type {any} */ ctx,
  ) => {
    const me = /** @type {string} */ (ctx.actor?.userId);
    await uow.run(({ stores }) =>
      stores.gameSettings.put(me, { flirty: input.flirty, nudges: input.nudges }, clock.now()),
    );
    return { flirty: input.flirty, nudges: input.nudges };
  };

  // ---- Ending because the conversation ended -------------------------------------------------

  /**
   * Ends the open game of a conversation that just closed (unmatch, block, ban, deletion): the
   * hidden half is emptied, both players are told, and the end is counted.
   * @param {import('../ports.js').ChatStores} stores @param {string} conversationId
   * @param {(fn: () => unknown) => void} afterCommit @param {((e: any, p: unknown) => Promise<unknown>) | undefined} emit
   */
  async function endForClosedConversation(stores, conversationId, afterCommit, emit) {
    const g = await stores.games.closeOpen(conversationId, clock.now());
    if (!g) return false;
    if (emit) await emitEnded(emit, g, 'closed');
    afterCommit(() => {
      for (const u of [g.inviterId, g.inviteeId])
        sockets.emitToUser(u, 'game.update', { game: gameView(g, u) });
    });
    return true;
  }

  // ---- Sweeper and nudges ---------------------------------------------------------------------

  /** Lapses unanswered invites and ends idle games (hidden state purged). Every five minutes. */
  async function sweep() {
    await ensureSeeded();
    const now = clock.now();
    const idleBefore = new Date(now.getTime() - cfg.idleHours * 3_600_000);
    let n = 0;
    for (;;) {
      const done = await uow.run(async ({ stores, emit }) => {
        const lapsed = await stores.games.lapsedInvites(now, SWEEP_BATCH);
        const idle = await stores.games.idleActive(idleBefore, SWEEP_BATCH);
        /** @type {{ conversationId: string, game: GameRecord, messages: import('../ports.js').MessageRecord[] }[]} */
        const finished = [];
        for (const g of [...lapsed, ...idle]) {
          const conversation = await stores.conversations.findForUpdate(g.conversationId);
          const next = {
            ...g,
            status: /** @type {'expired' | 'ended'} */ (
              g.status === 'invited' ? 'expired' : 'ended'
            ),
            hidden: {},
            endedReason: 'expired',
            endedAt: now,
            updatedAt: now,
          };
          await stores.games.save(g.id, {
            status: next.status,
            state: g.state,
            hidden: {},
            endedReason: 'expired',
            endedAt: now,
            at: now,
          });
          const messages =
            conversation && !conversation.closedAt
              ? await postCards(stores, conversation, next, g.inviterId, [
                  g.status === 'invited' ? { c: 'later' } : { c: 'end', why: 'ended' },
                ])
              : [];
          await emitEnded(emit, g, 'expired');
          finished.push({ conversationId: g.conversationId, game: next, messages });
        }
        return finished;
      });
      for (const f of done) {
        const conversation = await read((stores) => stores.conversations.find(f.conversationId));
        if (conversation) await publish({ conversation, game: f.game, messages: f.messages });
      }
      n += done.length;
      if (done.length < 1) break;
    }
    const counts = await read((stores) => stores.games.countsByStatus());
    for (const c of counts.filter((x) => x.status === 'active' || x.status === 'invited')) {
      metrics.setGauge(
        'vouch_chat_games_open',
        'Open games by game and status.',
        { game: c.game, status: c.status },
        c.n,
      );
    }
    return n;
  }

  /**
   * Behind `chat.games.nudges`: a new match with no messages after 24 hours, or a conversation quiet
   * for N days, gets ONE suggestion card. At most one nudge per conversation per week and a few per
   * person per day; people can turn them off. The push (if any) is the notifications module's call.
   */
  async function nudges() {
    if (!(await cfg.nudgesEnabled())) return 0;
    await ensureSeeded();
    const now = clock.now();
    const candidates = await read((stores) =>
      stores.gameNudges.candidates({
        newMatchBefore: new Date(now.getTime() - DAY_MS),
        inactiveBefore: new Date(now.getTime() - cfg.inactiveDays * DAY_MS),
        limit: 200,
      }),
    );
    let sent = 0;
    for (const c of candidates) {
      const conversation = await read((stores) => stores.conversations.find(c.id));
      if (!conversation || conversation.closedAt) continue;
      const members = [conversation.userLow, conversation.userHigh];
      const settings = await read((stores) => stores.gameSettings.get(members));
      if (members.some((u) => settings.get(u)?.nudges === false)) continue;
      const done = await uow.run(async ({ stores, emit }) => {
        const locked = await stores.conversations.findForUpdate(conversation.id);
        if (!locked || locked.closedAt) return null;
        if (
          (await stores.gameNudges.countForConversation(
            conversation.id,
            new Date(now.getTime() - 7 * DAY_MS),
          )) > 0
        )
          return null;
        for (const u of members) {
          if (
            (await stores.gameNudges.countForUser(u, new Date(now.getTime() - DAY_MS))) >=
            cfg.nudgesPerUserPerDay
          )
            return null;
        }
        if (await stores.games.open(conversation.id)) return null;
        const recipient = c.kind === 'new_match' ? conversation.userHigh : conversation.userLow;
        const sender =
          recipient === conversation.userLow ? conversation.userHigh : conversation.userLow;
        const pseudo = /** @type {GameRecord} */ ({
          id: newId(),
          conversationId: conversation.id,
          game: 'would_you_rather',
        });
        const messages = await postCards(stores, conversation, pseudo, sender, [
          { c: 'nudge', k: c.kind },
        ]);
        for (const u of members)
          await stores.gameNudges.insert({
            id: newId(),
            conversationId: conversation.id,
            userId: u,
            kind: c.kind,
            at: now,
          });
        await emit(gameNudge, {
          conversationId: conversation.id,
          recipientId: recipient,
          kind: c.kind,
          at: now.toISOString(),
        });
        return { messages };
      });
      if (done) {
        const ids = await publicIdsOf(members);
        for (const m of done.messages)
          for (const u of members) sockets.emitToUser(u, 'message.new', messageView(m, ids));
        sent += 1;
      }
    }
    if (sent > 0) logger.info({ sent }, 'game nudges posted');
    return sent;
  }

  return {
    getGame,
    getCatalog,
    invite,
    accept,
    decline,
    actInGame: act,
    skipGame: skip,
    endGame: end,
    getGameSettings: getSettings,
    putGameSettings: putSettings,
    endForClosedConversation,
    sweepGames: sweep,
    gameNudges: nudges,
    ensureGamesSeeded: ensureSeeded,
    GAME_LIMITS,
  };
}
