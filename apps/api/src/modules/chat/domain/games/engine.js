// @ts-check
/* eslint-disable security/detect-object-injection -- lookups use fixed tables and validated indexes */
import { GAME_LIMITS, GAMES } from './catalog.js';
import { hash32, parseEmojiClue, sameAnswer } from './text.js';

/**
 * The game engine (ADR 0095): pure functions over `{ state, hidden }`. `state` is public (both
 * players may be shown any part of it, except what a view hides until a reveal); `hidden` is
 * the secret half (picks before reveal, the 20 Questions secret, the Two Truths lie) and leaves
 * only through `viewOf`, for its owner, or through a reveal card. Nothing here touches the
 * database, the clock or the network: the application passes in `io.draw`.
 *
 * Slots: 0 is the player who sent the invite, 1 the player who accepted. Cards use slots, so a
 * card needs no user id.
 *
 * @typedef {{ id: string, kind: string, text: string, options?: string[] }} Prompt
 * @typedef {{ draw: (kinds: readonly string[], seed: string, used: readonly string[]) => Prompt | null }} Io
 * @typedef {{ c: string, [k: string]: unknown }} Card
 * @typedef {{ state: Record<string, any>, hidden: Record<string, any> }} Game
 * @typedef {Game & { cards: Card[], ended: { reason: 'completed' | 'ended' } | null, shown: string[], skipped: string[] }} Step
 * @typedef {{ type: 'choose' | 'answer' | 'set' | 'ask' | 'guess' | 'skip' | 'end', value?: unknown, text?: string, texts?: string[], clue?: string }} Action
 */

export class GameError extends Error {
  /** @param {'NOT_YOUR_TURN' | 'INVALID_ACTION' | 'DECK_EMPTY'} code */
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const bad = () => new GameError('INVALID_ACTION');
const other = (/** @type {number} */ slot) => 1 - slot;
/** @param {unknown} v @param {number} max */
const text = (v, max) => {
  if (typeof v !== 'string') throw bad();
  const t = v.trim();
  if (t.length < 1 || t.length > max) throw bad();
  return t;
};
/** @param {unknown} v @param {number} n */
const index = (v, n) => {
  if (!Number.isInteger(v) || /** @type {number} */ (v) < 0 || /** @type {number} */ (v) >= n)
    throw bad();
  return /** @type {number} */ (v);
};

/** Pick games: both players answer the same prompt. `reveal` says when answers are shown. */
const PICK = {
  would_you_rather: { reveal: 'round', options: 'prompt' },
  this_or_that: { reveal: 'round', options: 'prompt' },
  never_have_i_ever: { reveal: 'round', options: 2 },
  compat_quiz: { reveal: 'end', options: 'prompt' },
  guess_my_answer: { reveal: 'round', options: 'prompt' },
};

/** @param {string} game */
const isPick = (game) => new Map(Object.entries(PICK)).has(game);

/** The public card for a prompt. @param {Prompt} p @param {number} round */
const promptCard = (p, round) => ({
  c: 'prompt',
  r: round,
  k: p.kind,
  t: p.text,
  ...(p.options ? { o: p.options } : {}),
});

/**
 * The start of a game: called when the invitee accepts.
 * @param {Game} game0 @param {Io} io
 * @returns {Step}
 */
export function begin(game0, io) {
  const { state } = game0;
  const g = state.g;
  /** @type {Step} */
  const out = { state: { ...state }, hidden: {}, cards: [], ended: null, shown: [], skipped: [] };
  const s = out.state;
  s.round = 0;
  s.rounds = GAMES[/** @type {keyof typeof GAMES} */ (g)].rounds;
  s.used = [];
  s.skips = 0;
  s.reveals = [];
  s.tally = 0;
  if (g === 'compat_quiz') {
    const qs = drawMany(io, ['quiz'], s, s.rounds);
    s.questions = qs;
    s.progress = [0, 0];
    out.hidden = { picks: [[], []] };
    s.step = 'answer';
    s.turn = null;
    out.shown.push(...qs.map((q) => q.id));
    out.cards.push({ c: 'start', n: s.rounds });
  } else if (isPick(g)) {
    startPickRound(out, io);
  } else if (g === 'truth_or_dare') {
    s.step = 'choose';
    s.turn = 0;
    out.cards.push({ c: 'turn', r: 0, u: 0 });
  } else if (g === 'two_truths') {
    s.step = 'write';
    s.turn = 0;
    out.cards.push({ c: 'turn', r: 0, u: 0 });
  } else if (g === 'emoji_movie') {
    s.step = 'clue';
    s.turn = 0;
    out.cards.push({ c: 'turn', r: 0, u: 0 });
  } else if (g === 'twenty_questions') {
    // The person who accepted thinks of something; the person who invited asks.
    s.step = 'secret';
    s.turn = 1;
    s.asked = 0;
    s.wrong = 0;
    s.qa = [];
    out.cards.push({ c: 'turn', r: 0, u: 1 });
  }
  return out;
}

/** @param {Io} io @param {readonly string[]} kinds @param {Record<string, any>} s @param {number} n */
function drawMany(io, kinds, s, n) {
  /** @type {Prompt[]} */
  const list = [];
  const used = [...(s.used ?? [])];
  for (let i = 0; i < n; i += 1) {
    const p = io.draw(kinds, `${s.seed}:${s.round ?? 0}:${i}`, used);
    if (!p) throw new GameError('DECK_EMPTY');
    used.push(p.id);
    list.push(p);
  }
  s.used = used;
  return list;
}

/** Draws and posts the prompt of the current round of a pick game. @param {Step} out @param {Io} io */
function startPickRound(out, io) {
  const s = out.state;
  const kinds = GAMES[/** @type {keyof typeof GAMES} */ (s.g)].prompts;
  const p = io.draw(kinds, `${s.seed}:${s.round}:${s.skips}`, s.used);
  if (!p) throw new GameError('DECK_EMPTY');
  s.used = [...s.used, p.id];
  s.prompt = p;
  s.step = 'pick';
  s.turn = null;
  out.hidden = { picks: [null, null] };
  out.shown.push(p.id);
  const c = promptCard(p, s.round);
  if (s.g === 'guess_my_answer') s.target = s.round % 2;
  out.cards.push(s.g === 'guess_my_answer' ? { ...c, u: s.target } : c);
}

/**
 * One player's action.
 * @param {Game} game0 @param {Action} action @param {number} slot @param {Io} io
 * @returns {Step}
 */
export function act(game0, action, slot, io) {
  /** @type {Step} */
  const out = {
    state: structuredClone(game0.state),
    hidden: structuredClone(game0.hidden),
    cards: [],
    ended: null,
    shown: [],
    skipped: [],
  };
  const s = out.state;
  if (s.done) throw bad();
  if (action.type === 'end') return finish(out, 'ended');
  const g = s.g;
  if (isPick(g)) return actPick(out, action, slot, io);
  if (g === 'truth_or_dare') return actTruthOrDare(out, action, slot, io);
  if (g === 'two_truths') return actTwoTruths(out, action, slot);
  if (g === 'emoji_movie') return actEmoji(out, action, slot);
  return actTwenty(out, action, slot);
}

/** Ends the game: reveals what a game may reveal and posts the summary and end cards. @param {Step} out @param {'completed' | 'ended'} reason */
function finish(out, reason) {
  const s = out.state;
  if (s.g === 'twenty_questions' && out.hidden.secret !== undefined && !s.revealed) {
    s.revealed = true;
    out.cards.push({
      c: 'reveal',
      secret: out.hidden.secret,
      solved: Boolean(s.solved),
      n: s.asked,
    });
  }
  if (reason === 'completed') out.cards.push(summaryCard(s));
  out.cards.push({ c: 'end', why: reason });
  s.done = true;
  s.step = 'done';
  s.turn = null;
  out.hidden = {};
  out.ended = { reason };
  return out;
}

/** @param {Record<string, any>} s */
function summaryCard(s) {
  if (s.g === 'two_truths') return { c: 'summary', n: s.tally, of: s.rounds };
  if (s.g === 'emoji_movie') return { c: 'summary', n: s.tally, of: s.rounds };
  if (s.g === 'twenty_questions') return { c: 'summary', n: s.asked, of: GAME_LIMITS.maxQuestions };
  if (s.g === 'truth_or_dare') return { c: 'summary', n: s.round, of: s.rounds };
  return { c: 'summary', n: s.tally, of: s.rounds };
}

/** Moves a pick game to its next round, or finishes. @param {Step} out @param {Io} io */
function nextPickRound(out, io) {
  const s = out.state;
  s.round += 1;
  s.skips = 0;
  if (s.round >= s.rounds) return finish(out, 'completed');
  startPickRound(out, io);
  return out;
}

/** @param {Step} out @param {Action} action @param {number} slot @param {Io} io */
function actPick(out, action, slot, io) {
  const s = out.state;
  const quiz = s.g === 'compat_quiz';
  const optionCount =
    PICK[/** @type {keyof typeof PICK} */ (s.g)].options === 2
      ? 2
      : (s.prompt?.options?.length ?? s.questions?.[0]?.options?.length ?? 2);

  if (quiz) {
    const at = s.progress[slot];
    if (at >= s.rounds) throw bad();
    const q = s.questions[at];
    if (action.type === 'skip') {
      out.skipped.push(q.id);
      out.hidden.picks[slot].push(-1);
    } else if (action.type === 'answer') {
      out.hidden.picks[slot].push(index(action.value, q.options.length));
    } else throw bad();
    s.progress[slot] += 1;
    if (s.progress[0] >= s.rounds && s.progress[1] >= s.rounds) {
      const [a, b] = out.hidden.picks;
      const results = s.questions.map((/** @type {Prompt} */ q, /** @type {number} */ i) => ({
        t: q.text,
        o: q.options,
        a: a[i],
        b: b[i],
        same: a[i] >= 0 && a[i] === b[i],
      }));
      s.tally = results.filter((/** @type {any} */ r) => r.same).length;
      s.results = results;
      out.cards.push({ c: 'reveal', n: s.tally, of: s.rounds });
      return finish(out, 'completed');
    }
    return out;
  }

  if (s.step !== 'pick') throw bad();
  if (action.type === 'skip') {
    out.skipped.push(s.prompt.id);
    s.skips += 1;
    if (s.skips > GAME_LIMITS.maxSkipsPerRound) return nextPickRound(out, io);
    out.cards.push({ c: 'skip', r: s.round, u: slot });
    startPickRound(out, io);
    return out;
  }
  if (action.type !== 'answer') throw bad();
  // Guess My Answer: the target answers about themself, the other player predicts it.
  if (out.hidden.picks[slot] !== null) throw bad();
  out.hidden.picks[slot] = index(action.value, optionCount);
  if (out.hidden.picks[0] === null || out.hidden.picks[1] === null) return out;
  const [a, b] = out.hidden.picks;
  const same = a === b;
  if (same) s.tally += 1;
  const reveal = { c: 'reveal', r: s.round, p: [a, b], same };
  s.reveals = [
    ...s.reveals,
    { r: s.round, t: s.prompt.text, o: s.prompt.options ?? null, p: [a, b], same },
  ];
  out.cards.push(reveal);
  return nextPickRound(out, io);
}

/** @param {Step} out @param {Action} action @param {number} slot @param {Io} io */
function actTruthOrDare(out, action, slot, io) {
  const s = out.state;
  if (slot !== s.turn) throw new GameError('NOT_YOUR_TURN');
  /** Next turn, or the end. */
  const advance = () => {
    s.round += 1;
    s.turn = other(slot);
    s.step = 'choose';
    s.prompt = null;
    if (s.round >= s.rounds) return finish(out, 'completed');
    out.cards.push({ c: 'turn', r: s.round, u: s.turn });
    return out;
  };
  if (action.type === 'skip') {
    if (s.prompt) out.skipped.push(s.prompt.id);
    out.cards.push({ c: 'skip', r: s.round, u: slot });
    return advance();
  }
  if (s.step === 'choose') {
    if (action.type !== 'choose' || (action.value !== 'truth' && action.value !== 'dare'))
      throw bad();
    const p = io.draw([action.value], `${s.seed}:${s.round}`, s.used);
    if (!p) throw new GameError('DECK_EMPTY');
    s.used = [...s.used, p.id];
    s.prompt = p;
    s.step = 'respond';
    out.shown.push(p.id);
    out.cards.push({ ...promptCard(p, s.round), u: slot });
    return out;
  }
  if (action.type !== 'answer') throw bad();
  out.cards.push({ c: 'answer', r: s.round, u: slot, t: text(action.text, GAME_LIMITS.answerMax) });
  return advance();
}

/** @param {Step} out @param {Action} action @param {number} slot */
function actTwoTruths(out, action, slot) {
  const s = out.state;
  if (slot !== s.turn) throw new GameError('NOT_YOUR_TURN');
  /** The next round (the other player writes), or the end. */
  const advance = () => {
    s.round += 1;
    if (s.round >= s.rounds) return finish(out, 'completed');
    s.step = 'write';
    s.turn = s.round % 2;
    out.hidden = {};
    out.cards.push({ c: 'turn', r: s.round, u: s.turn });
    return out;
  };
  if (s.step === 'write') {
    if (action.type === 'skip') {
      out.cards.push({ c: 'skip', r: s.round, u: slot });
      return advance();
    }
    if (action.type !== 'set' || !Array.isArray(action.texts) || action.texts.length !== 3)
      throw bad();
    const statements = action.texts.map((t) => text(t, GAME_LIMITS.statementMax));
    const lie = index(action.value, 3);
    out.hidden = { lie, statements };
    s.step = 'guess';
    s.turn = other(slot);
    s.writer = slot;
    out.cards.push({ c: 'statements', r: s.round, u: slot, st: statements });
    return out;
  }
  // The guess (or a skip: the round is shown without a guess).
  const { lie, statements } = out.hidden;
  if (action.type === 'skip') {
    out.cards.push({ c: 'reveal', r: s.round, u: s.writer, lie, g: null, ok: false });
    return advance();
  }
  if (action.type !== 'answer') throw bad();
  const guess = index(action.value, 3);
  const ok = guess === lie;
  if (ok) s.tally += 1;
  s.reveals = [...s.reveals, { r: s.round, u: s.writer, st: statements, lie, g: guess, ok }];
  out.cards.push({ c: 'reveal', r: s.round, u: s.writer, lie, g: guess, ok });
  return advance();
}

/** @param {Step} out @param {Action} action @param {number} slot */
function actEmoji(out, action, slot) {
  const s = out.state;
  if (slot !== s.turn) throw new GameError('NOT_YOUR_TURN');
  /** Reveals the round's answer, then the next round or the end. @param {boolean} solved */
  const close = (solved) => {
    const answer = out.hidden.answer;
    if (solved) s.tally += 1;
    s.reveals = [...s.reveals, { r: s.round, a: answer, solved, clue: s.clue }];
    out.cards.push({ c: 'reveal', r: s.round, a: answer, solved, n: s.guesses });
    s.round += 1;
    if (s.round >= s.rounds) return finish(out, 'completed');
    s.step = 'clue';
    s.turn = s.round % 2;
    s.clue = null;
    s.guesses = 0;
    out.hidden = {};
    out.cards.push({ c: 'turn', r: s.round, u: s.turn });
    return out;
  };
  if (s.step === 'clue') {
    if (action.type === 'skip') {
      out.cards.push({ c: 'skip', r: s.round, u: slot });
      s.round += 1;
      if (s.round >= s.rounds) return finish(out, 'completed');
      s.turn = s.round % 2;
      out.cards.push({ c: 'turn', r: s.round, u: s.turn });
      return out;
    }
    if (action.type !== 'set') throw bad();
    const clue = parseEmojiClue(String(action.clue ?? ''));
    if (!clue) throw bad();
    const answer = text(action.text, GAME_LIMITS.guessMax);
    out.hidden = { answer };
    s.clue = clue;
    s.guesses = 0;
    s.step = 'guess';
    s.turn = other(slot);
    out.cards.push({ c: 'clue', r: s.round, u: slot, e: clue });
    return out;
  }
  if (action.type === 'skip') return close(false);
  if (action.type !== 'guess') throw bad();
  const guess = text(action.text, GAME_LIMITS.guessMax);
  s.guesses += 1;
  const solved = sameAnswer(guess, out.hidden.answer);
  out.cards.push({ c: 'guess', r: s.round, u: slot, t: guess, n: s.guesses, ok: solved });
  if (solved || s.guesses >= GAME_LIMITS.maxGuessesEmoji) return close(solved);
  return out;
}

/** @param {Step} out @param {Action} action @param {number} slot */
function actTwenty(out, action, slot) {
  const s = out.state;
  if (slot !== s.turn) throw new GameError('NOT_YOUR_TURN');
  const done = () => {
    if (s.asked >= GAME_LIMITS.maxQuestions) return finish(out, 'completed');
    s.step = 'ask';
    s.turn = 0;
    return out;
  };
  if (s.step === 'secret') {
    if (action.type !== 'set') throw bad();
    out.hidden = { secret: text(action.text, GAME_LIMITS.secretMax) };
    s.step = 'ask';
    s.turn = 0;
    out.cards.push({ c: 'ready' });
    return out;
  }
  if (s.step === 'ask') {
    if (action.type === 'guess') {
      const guess = text(action.text, GAME_LIMITS.guessMax);
      s.asked += 1;
      const solved = sameAnswer(guess, out.hidden.secret);
      out.cards.push({ c: 'guess', n: s.asked, t: guess, ok: solved });
      if (solved) {
        s.solved = true;
        return finish(out, 'completed');
      }
      s.wrong += 1;
      return done();
    }
    if (action.type !== 'ask') throw bad();
    s.asked += 1;
    s.question = text(action.text, GAME_LIMITS.questionMax);
    s.step = 'answer';
    s.turn = 1;
    out.cards.push({ c: 'question', n: s.asked, t: s.question });
    return out;
  }
  // The thinker answers yes or no (or passes).
  if (action.type === 'skip') {
    out.cards.push({ c: 'answer', n: s.asked, a: 2 });
    return done();
  }
  if (action.type !== 'answer') throw bad();
  const a = index(action.value, 2);
  out.cards.push({ c: 'answer', n: s.asked, a });
  return done();
}

/**
 * What one player may see of a game: the public state, their own pending picks, and nothing of
 * the other player's hidden half. Reveals are in `state` once they have happened.
 * @param {Game} game @param {number} slot
 */
export function viewOf({ state: s, hidden }, slot) {
  const g = s.g;
  /** @type {Record<string, any>} */
  const mine = {};
  if (!s.done) {
    if (g === 'compat_quiz') mine.answered = hidden.picks?.[slot]?.length ?? 0;
    else if (isPick(g)) mine.pick = hidden.picks?.[slot] ?? null;
    else if (g === 'twenty_questions' && slot === 1) mine.secret = hidden.secret ?? null;
    else if (g === 'emoji_movie' && s.step === 'guess' && s.turn !== slot)
      mine.answer = hidden.answer ?? null;
    else if (g === 'two_truths' && s.step === 'guess' && s.turn !== slot)
      mine.lie = hidden.lie ?? null;
  }
  /** @type {'you' | 'them' | 'both' | 'none'} */
  let awaiting = 'none';
  if (!s.done) {
    if (s.turn === slot) awaiting = 'you';
    else if (s.turn === null || s.turn === undefined) {
      if (g === 'compat_quiz') awaiting = (s.progress?.[slot] ?? 0) >= s.rounds ? 'them' : 'you';
      else
        awaiting =
          hidden.picks?.[slot] !== null && hidden.picks?.[slot] !== undefined ? 'them' : 'you';
    } else awaiting = 'them';
  }
  const quiz =
    g === 'compat_quiz' && !s.done ? { questions: s.questions, progress: s.progress } : {};
  return {
    game: g,
    intensity: s.intensity,
    deck: s.deck,
    lang: s.lang,
    youAre: slot,
    step: s.step,
    round: s.round,
    rounds: s.rounds,
    prompt: s.prompt ?? null,
    clue: s.clue ?? null,
    asked: s.asked ?? 0,
    guesses: s.guesses ?? 0,
    target: s.target ?? null,
    statements: s.step === 'guess' && g === 'two_truths' ? (hidden.statements ?? null) : null,
    awaiting,
    mine,
    reveals: s.reveals ?? [],
    results: s.results ?? null,
    tally: s.tally ?? 0,
    done: Boolean(s.done),
    ...quiz,
  };
}

/** Draws a prompt: the first unused one at a stable pseudo-random position. @param {readonly Prompt[]} pool @param {readonly string[]} kinds @param {string} seed @param {readonly string[]} used */
export function pickPrompt(pool, kinds, seed, used) {
  const usable = pool.filter((p) => kinds.includes(p.kind) && !used.includes(p.id));
  if (usable.length === 0) return null;
  return usable[hash32(seed) % usable.length] ?? null;
}
