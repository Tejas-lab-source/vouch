// @ts-check
import {
  answerMeet,
  askMeet,
  cancelMeet,
  dismissFreeNowWave,
  endFreeNow,
  getFreeNow,
  getFreeNowIntro,
  getMeet,
  getMyCampus,
  setMeetStatus,
  startFreeNow,
  waveBackFreeNow,
  waveFreeNow,
} from '@vouch/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MY_CAMPUS_KEY } from '../college/index.js';
import { useFlags, useServices } from '../react.jsx';

/**
 * Phase 34 — Free now and Meet here on the client. The server decides everything (who is listed,
 * the crowd rule, who may be waved at, expiry); these hooks only carry its answers. There is no
 * location anywhere, no polling and no timer job: the list is read when the screen opens, on
 * pull-to-refresh and when the realtime connection says something changed.
 */

export const FREE_NOW_FLAG = 'free_now.v1';
export const MEET_FLAG = 'meet_here.v1';
export const FREE_NOW_ACTIVITIES = /** @type {const} */ (['chai', 'food', 'walk', 'study']);
export const FREE_NOW_AUDIENCES = /** @type {const} */ (['everyone', 'women', 'matches']);
export const MEET_TIMES = /** @type {const} */ ([0, 10, 20]);
/** i18n key of each meeting time and status. */
export const MEET_TIME_KEY = Object.freeze({
  0: 'meet.time.now',
  10: 'meet.time.ten',
  20: 'meet.time.twenty',
});
export const MEET_STATUS_KEY = Object.freeze({
  not_left: 'meet.status.notLeft',
  on_the_way: 'meet.status.onTheWay',
  here: 'meet.status.here',
});

export const freeNowKeys = Object.freeze({
  view: () => /** @type {const} */ (['vouch', 'free-now']),
  intro: (/** @type {string} */ matchId) =>
    /** @type {const} */ (['vouch', 'free-now', 'intro', matchId]),
  meet: (/** @type {string} */ conversationId) =>
    /** @type {const} */ (['vouch', 'meet', conversationId]),
});

/** @param {string} key */
const useFlag = (key) => new Map(Object.entries(useFlags())).get(key) === true;
export const useFreeNowEnabled = () => useFlag(FREE_NOW_FLAG);
export const useMeetEnabled = () => useFlag(MEET_FLAG);

/**
 * i18n keys of the three ready lines for an activity (the "You both waved" chat opener).
 * @param {string | null | undefined} activity
 */
export function freeNowStarterKeys(activity) {
  const a = FREE_NOW_ACTIVITIES.includes(/** @type {any} */ (activity)) ? activity : 'chai';
  return ['one', 'two', 'three'].map((n) => `freeNow.starter.${a}.${n}`);
}

/**
 * Whole minutes left until `endsAt` (never negative).
 * @param {string | null | undefined} endsAt @param {number} [now]
 */
export function minutesLeft(endsAt, now = Date.now()) {
  if (!endsAt) return 0;
  return Math.max(0, Math.ceil((new Date(endsAt).getTime() - now) / 60_000));
}

/**
 * A clock time such as "5:30" in the viewer's own zone (no date, no place).
 * @param {string} iso @param {string} [locale]
 */
export function clockTime(iso, locale = 'en-IN') {
  return new Date(iso).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

/**
 * What the Free now screen should show.
 * @param {{ isLoading?: boolean, isError?: boolean, error?: unknown, data?: any }} query
 * @param {{ online?: boolean, now?: number }} [env]
 * @returns {'loading' | 'offline' | 'error' | 'disabled' | 'campus' | 'not_free' | 'expired' | 'quiet' | 'list'}
 */
export function freeNowScreen(query, { online = true, now = Date.now() } = {}) {
  const code = /** @type {any} */ (query.error)?.code;
  if (code === 'FEATURE_DISABLED') return 'disabled';
  if (code === 'CAMPUS_REQUIRED') return 'campus';
  if (!query.data) {
    if (!online) return 'offline';
    if (query.isError) return 'error';
    return 'loading';
  }
  const data = query.data;
  if (data.state === 'not_free') return 'not_free';
  if (data.me && new Date(data.me.endsAt).getTime() <= now) return 'expired';
  return data.state === 'quiet' ? 'quiet' : 'list';
}

/** The Free now view, read on open and when the realtime connection says it changed. */
export function useFreeNow({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: freeNowKeys.view(),
    queryFn: () => getFreeNow(client, {}),
    enabled,
    retry: false,
    refetchOnWindowFocus: true,
  });
}

/** Start, end, wave, wave back and not now. */
export function useFreeNowActions() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: freeNowKeys.view() });
  const start = useMutation({
    /** @param {{ activity: string, audience: string }} body */
    mutationFn: (body) => startFreeNow(client, { body: /** @type {any} */ (body) }),
    onSuccess: refresh,
  });
  const end = useMutation({ mutationFn: () => endFreeNow(client, {}), onSuccess: refresh });
  const wave = useMutation({
    /** @param {string} targetId */
    mutationFn: (targetId) => waveFreeNow(client, { body: { targetId } }),
    // "Waved" at once; the answer is always the same, so nothing else changes.
    onMutate: (targetId) => {
      queryClient.setQueryData(freeNowKeys.view(), (/** @type {any} */ v) =>
        v
          ? {
              ...v,
              people: v.people.map((/** @type {any} */ p) =>
                p.card.userId === targetId ? { ...p, waved: true } : p,
              ),
            }
          : v,
      );
    },
  });
  const waveBack = useMutation({
    /** @param {string} waveId */
    mutationFn: (waveId) => waveBackFreeNow(client, { params: { id: waveId } }),
    onSuccess: refresh,
  });
  const dismiss = useMutation({
    /** @param {string} waveId */
    mutationFn: (waveId) => dismissFreeNowWave(client, { params: { id: waveId } }),
    onMutate: (waveId) => {
      queryClient.setQueryData(freeNowKeys.view(), (/** @type {any} */ v) =>
        v ? { ...v, waves: v.waves.filter((/** @type {any} */ w) => w.waveId !== waveId) } : v,
      );
    },
  });
  return { start, end, wave, waveBack, dismiss, refresh };
}

/** The activity that made this match through Free now, or null (for "You both waved"). @param {string} matchId @param {{ enabled?: boolean }} [o] */
export function useFreeNowIntro(matchId, { enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: freeNowKeys.intro(matchId),
    queryFn: async () => (await getFreeNowIntro(client, { params: { id: matchId } })).activity,
    enabled: enabled && Boolean(matchId),
    retry: false,
    staleTime: Infinity,
  });
}

/**
 * The campus context for Free now's "pick your campus" screen (the existing picker). Unlike
 * `useMyCampus` it does not wait for the College Hub flag. Shares its cache key.
 * @param {{ enabled?: boolean }} [o]
 */
export function useFreeNowCampus({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: MY_CAMPUS_KEY,
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () =>
      /** @type {import('../college/index.js').CampusContext} */ (await getMyCampus(client)),
  });
}

// ---- Meet here -------------------------------------------------------------------------------

/** The places and the plan of a chat (realtime `meet.update` writes the plan into this key). @param {string} conversationId @param {{ enabled?: boolean }} [o] */
export function useMeet(conversationId, { enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: freeNowKeys.meet(conversationId),
    queryFn: () => getMeet(client, { params: { id: conversationId } }),
    enabled: enabled && Boolean(conversationId),
    retry: false,
  });
}

/** @param {string} conversationId */
export function useMeetActions(conversationId) {
  const { client } = useServices();
  const queryClient = useQueryClient();
  /** @param {any} plan */
  const store = (plan) => {
    queryClient.setQueryData(freeNowKeys.meet(conversationId), (/** @type {any} */ v) =>
      v ? { ...v, plan } : v,
    );
    return plan;
  };
  const params = { id: conversationId };
  const ask = useMutation({
    /** @param {{ placeId: string, inMinutes: 0 | 10 | 20 }} body */
    mutationFn: (body) => askMeet(client, { params, body }),
    onSuccess: store,
  });
  const answer = useMutation({
    /** @param {{ planId: string, answer: 'ok' | 'not_today' }} a */
    mutationFn: ({ planId, answer: value }) =>
      answerMeet(client, { params: { ...params, planId }, body: { answer: value } }),
    onSuccess: store,
  });
  const status = useMutation({
    /** @param {{ planId: string, status: 'on_the_way' | 'here' }} a */
    mutationFn: ({ planId, status: value }) =>
      setMeetStatus(client, { params: { ...params, planId }, body: { status: value } }),
    onSuccess: store,
  });
  const cancel = useMutation({
    /** @param {string} planId */
    mutationFn: (planId) => cancelMeet(client, { params: { ...params, planId } }),
    onSuccess: store,
  });
  return { ask, answer, status, cancel };
}

/**
 * Where a plan stands for me.
 * @param {any} plan
 * @returns {'none' | 'waiting' | 'asked_me' | 'accepted' | 'both_here' | 'closed'}
 */
export function meetStage(plan) {
  if (!plan) return 'none';
  if (plan.state === 'asked') return plan.askedByMe ? 'waiting' : 'asked_me';
  if (plan.state === 'accepted') {
    return plan.myStatus === 'here' && plan.theirStatus === 'here' ? 'both_here' : 'accepted';
  }
  return 'closed';
}

/** The next status I can set, or null. @param {string} myStatus */
export const nextMeetStatus = (myStatus) =>
  myStatus === 'not_left' ? 'on_the_way' : myStatus === 'on_the_way' ? 'here' : null;
