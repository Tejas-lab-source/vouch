// @ts-check
/* eslint-disable security/detect-object-injection -- fixed index into a short array */
import {
  acceptGame,
  actInGame,
  declineGame,
  endGame,
  getConversationGame,
  getConversationGameCatalog,
  getGameSettings,
  inviteToGame,
  putGameSettings,
  skipGame,
} from '@vouch/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useFlags, useServices } from '../react.jsx';

/**
 * Chat games on the client (Phase 22, ADRs 0095 to 0102). The server decides everything: who may
 * play, what is hidden, what each player sees. These hooks only carry its answers. Rules that hold
 * here:
 * - a player's own typed answers are never put in a query key, a log or an analytics event;
 * - Skip and End are always available while a game is open, and never cost anything (no score
 *   shown as a loss, no streak, no "you lost");
 * - there is no hidden state on the client: the view is the player's own and nothing more.
 */

/** The flag that shows games in a chat (`GET /v1/config` → `flags["chat.games.v1"]`). */
export const GAMES_FLAG = 'chat.games.v1';

/** The query keys of games (a conversation's game view, its catalog, my settings). */
export const gameKeys = Object.freeze({
  game: (/** @type {string} */ conversationId) =>
    /** @type {const} */ (['vouch', 'games', conversationId]),
  catalog: (/** @type {string} */ conversationId) =>
    /** @type {const} */ (['vouch', 'games', conversationId, 'catalog']),
  settings: () => /** @type {const} */ (['vouch', 'games', 'settings']),
});

/** The nine games in the order the picker lists them (labels come from i18n). */
export const GAME_ORDER = /** @type {const} */ ([
  'would_you_rather',
  'this_or_that',
  'truth_or_dare',
  'two_truths',
  'compat_quiz',
  'never_have_i_ever',
  'emoji_movie',
  'twenty_questions',
  'guess_my_answer',
]);

/** The i18n key part of each game (`games.name.<key>`, `games.desc.<key>`). */
export const GAME_KEY = Object.freeze({
  would_you_rather: 'wouldYouRather',
  this_or_that: 'thisOrThat',
  truth_or_dare: 'truthOrDare',
  two_truths: 'twoTruths',
  compat_quiz: 'compatQuiz',
  never_have_i_ever: 'neverHaveIEver',
  emoji_movie: 'emojiMovie',
  twenty_questions: 'twentyQuestions',
  guess_my_answer: 'guessMyAnswer',
});

/** Whether games are on for me. */
export function useGamesEnabled() {
  return new Map(Object.entries(useFlags())).get(GAMES_FLAG) === true;
}

/**
 * Reads the card in a `game` message body. Returns null for anything that is not a card, so a
 * malformed or future card shows nothing instead of breaking the chat.
 * @param {string} body
 * @returns {{ c: string, [key: string]: unknown } | null}
 */
export function parseGameCard(body) {
  try {
    const card = JSON.parse(body);
    return card && typeof card === 'object' && typeof card.c === 'string' ? card : null;
  } catch {
    return null;
  }
}

/** @typedef {ReturnType<typeof import('@vouch/contracts').GameView.parse>} GameView */

/**
 * What the controls of an open game should be, from my view alone. Skip and End are always there
 * for an active game; the other controls follow whose turn it is and the step.
 * `input` names the one control to show: `choice` (pick option N: `options` says how many),
 * `truth_dare`, `yes_no` (20 Questions), `lie` (Two Truths guess: pick one of three statements),
 * `statements` (Two Truths: write three and mark the lie), `clue` (Emoji Movie: clue and answer),
 * `secret` (20 Questions), `ask` (20 Questions: a question or a guess), `guess` (Emoji Movie) or
 * `answer` (a Truth or Dare reply).
 * @param {GameView | null | undefined} view
 * @returns {{ mode: 'none' | 'invitee' | 'inviter' | 'play' | 'wait', canSkip: boolean, canEnd: boolean, input: 'none' | 'choice' | 'truth_dare' | 'yes_no' | 'lie' | 'statements' | 'clue' | 'secret' | 'ask' | 'guess' | 'answer', options: number }}
 */
export function gameControls(view) {
  const off = /** @type {const} */ ({ canSkip: false, canEnd: false, input: 'none', options: 0 });
  if (!view || view.done || view.status === 'declined' || view.status === 'expired') {
    return { mode: 'none', ...off };
  }
  if (view.status === 'invited') {
    return {
      mode: view.youAre === 1 ? 'invitee' : 'inviter',
      ...off,
      canEnd: view.youAre === 0,
    };
  }
  const mine = view.awaiting === 'you' || view.awaiting === 'both';
  const base = { canSkip: true, canEnd: true };
  if (!mine) return { mode: 'wait', ...base, input: 'none', options: 0 };
  const step = view.step ?? '';
  const prompt = /** @type {{ o?: unknown[] } | null} */ (view.prompt);
  /** @type {ReturnType<typeof gameControls>['input']} */
  let input = 'none';
  let options = 0;
  const g = view.game;
  if (step === 'pick' || g === 'compat_quiz') {
    input = 'choice';
    const questions = /** @type {{ o?: unknown[] }[] | undefined} */ (view.questions);
    const mineAnswered = view.progress?.[view.youAre] ?? 0;
    options = (g === 'compat_quiz' ? questions?.[mineAnswered]?.o?.length : prompt?.o?.length) ?? 2;
  } else if (g === 'truth_or_dare' && step === 'choose') input = 'truth_dare';
  else if (g === 'truth_or_dare') input = 'answer';
  else if (g === 'two_truths') input = step === 'write' ? 'statements' : 'lie';
  else if (g === 'emoji_movie') input = step === 'clue' ? 'clue' : 'guess';
  else if (g === 'twenty_questions')
    input = step === 'secret' ? 'secret' : step === 'ask' ? 'ask' : 'yes_no';
  if (input === 'lie') options = 3;
  if (input === 'yes_no') options = 2;
  return { mode: 'play', ...base, input, options };
}

/**
 * My view of this conversation's game, or null. Realtime `game.update` events write straight into
 * this key (see `queryCacheAdapter`); a refetch happens on focus and reconnect.
 * @param {string} conversationId @param {{ enabled?: boolean }} [options]
 */
export function useConversationGame(conversationId, { enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: gameKeys.game(conversationId),
    queryFn: async () =>
      (await getConversationGame(client, { params: { id: conversationId } })).game,
    enabled,
    retry: false,
  });
}

/** What the picker may offer in this conversation (flirty and campus only when allowed). @param {string} conversationId @param {{ enabled?: boolean }} [options] */
export function useGameCatalog(conversationId, { enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: gameKeys.catalog(conversationId),
    queryFn: () => getConversationGameCatalog(client, { params: { id: conversationId } }),
    enabled,
    retry: false,
  });
}

/**
 * The actions of a game. Each answer is the player's own new view, written to the cache at once.
 * @param {string} conversationId
 */
export function useGameActions(conversationId) {
  const { client } = useServices();
  const queryClient = useQueryClient();
  /** @param {{ game: GameView | null }} reply */
  const store = (reply) => {
    queryClient.setQueryData(gameKeys.game(conversationId), reply.game);
    return reply;
  };
  const params = { id: conversationId };
  const invite = useMutation({
    /** @param {{ game: string, intensity?: 'chill' | 'flirty', deck?: 'general' | 'campus', lang?: 'en' | 'hi' | 'hinglish' }} body */
    mutationFn: (body) => inviteToGame(client, { params, body: /** @type {any} */ (body) }),
    onSuccess: store,
  });
  const accept = useMutation({
    mutationFn: () => acceptGame(client, { params }),
    onSuccess: store,
  });
  const decline = useMutation({
    mutationFn: () => declineGame(client, { params }),
    onSuccess: store,
  });
  const skip = useMutation({ mutationFn: () => skipGame(client, { params }), onSuccess: store });
  const end = useMutation({ mutationFn: () => endGame(client, { params }), onSuccess: store });
  const act = useMutation({
    /** @param {{ type: 'choose' | 'answer' | 'set' | 'ask' | 'guess', value?: number | 'truth' | 'dare', text?: string, texts?: string[], clue?: string }} body */
    mutationFn: (body) => actInGame(client, { params, body }),
    onSuccess: store,
  });
  return { invite, accept, decline, skip, end, act };
}

/** My two game settings (Flirty games off by default, suggestions on). */
export function useGameSettings() {
  const { client } = useServices();
  const enabled = useGamesEnabled();
  return useQuery({
    queryKey: gameKeys.settings(),
    queryFn: () => getGameSettings(client),
    enabled,
    retry: false,
  });
}

/** Changes the settings; the answer is the new settings. */
export function useUpdateGameSettings() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ flirty: boolean, nudges: boolean }} body */
    mutationFn: (body) => putGameSettings(client, { body }),
    onSuccess: (settings) => queryClient.setQueryData(gameKeys.settings(), settings),
  });
}

/**
 * What kind of problem an error is, in words that never say why a person could not play.
 * @param {unknown} error
 * @returns {'rate' | 'closed' | 'unavailable' | 'error'}
 */
export function gameErrorKind(error) {
  const code = /** @type {{ code?: string } | null} */ (error)?.code;
  if (code === 'RATE_LIMITED') return 'rate';
  if (code === 'CONVERSATION_CLOSED' || code === 'NOT_A_MEMBER' || code === 'NOT_FOUND')
    return 'closed';
  if (code === 'FEATURE_DISABLED' || code === 'FORBIDDEN' || code === 'CONFLICT')
    return 'unavailable';
  return 'error';
}

/**
 * The gentle "you can always skip or end" reminder for the person who received a pushy message in
 * a game (`game.tip`). It is shown once and can be dismissed.
 * @param {string} conversationId
 */
export function useGameTip(conversationId) {
  const queryClient = useQueryClient();
  const key = /** @type {const} */ (['vouch', 'games', conversationId, 'tip']);
  const { data } = useQuery({
    queryKey: key,
    queryFn: () => false,
    staleTime: Infinity,
    enabled: false,
  });
  const dismiss = useCallback(
    () => queryClient.setQueryData(key, false),
    [queryClient, conversationId],
  );
  return { tip: data === true, dismiss };
}
