// @ts-check
import {
  createGossipPost,
  deleteGossipPost,
  deleteGossipReaction,
  getGossipSettings,
  getGossipSupport,
  giveGossipConsent,
  listGossip,
  listGossipNicknames,
  listMyGossipPosts,
  precheckGossip,
  putGossipReaction,
  putGossipSettings,
  reportGossipPost,
  withdrawGossipConsent,
} from '@vouch/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useConfig, useFlags, useServices } from '../react.jsx';

/**
 * Gossip for web and mobile (Phase 19, ADRs 0072 to 0078). The server decides what is shown and
 * what happens to a post; these hooks only carry its answers. The rules that hold everywhere:
 * - a post's text goes to the server in one call and is never put in a query key, a monitoring
 *   event or a log; the live hint check sends text with `PUT` and keeps nothing;
 * - nothing here ever holds an author: the API never returns one;
 * - the client never decides whether a post is allowed (the hints are only hints).
 */

/** The flag that shows the Gossip tab (`GET /v1/config` → `flags["gossip.v1"]`). */
export const GOSSIP_FLAG = 'gossip.v1';

/** The five reactions, in the order they are shown. */
export const GOSSIP_REACTIONS = /** @type {const} */ ([
  { id: 'laugh', emoji: '😂', labelKey: 'gossip.reaction.laugh' },
  { id: 'fire', emoji: '🔥', labelKey: 'gossip.reaction.fire' },
  { id: 'wow', emoji: '😮', labelKey: 'gossip.reaction.wow' },
  { id: 'coffee', emoji: '☕', labelKey: 'gossip.reaction.coffee' },
  { id: 'eyes', emoji: '👀', labelKey: 'gossip.reaction.eyes' },
]);

/** The report reasons, as the server lists them. */
export const GOSSIP_REPORT_REASONS = /** @type {const} */ ([
  ['names_someone', 'gossip.report.namesSomeone'],
  ['threat', 'gossip.report.threat'],
  ['sexual', 'gossip.report.sexual'],
  ['self_harm', 'gossip.report.selfHarm'],
  ['hate', 'gossip.report.hate'],
  ['harassment', 'gossip.report.harassment'],
  ['false_claim', 'gossip.report.falseClaim'],
  ['other', 'gossip.report.other'],
]);

export const gossipKeys = Object.freeze({
  all: /** @type {const} */ (['vouch', 'gossip']),
  /** Phase 26: `campus` = 'mine' for the College Hub (a sub-key, so list invalidations reach it). */
  list: (/** @type {'mine' | undefined} */ campus = undefined) =>
    campus
      ? /** @type {const} */ (['vouch', 'gossip', 'list', campus])
      : /** @type {const} */ (['vouch', 'gossip', 'list']),
  mine: () => /** @type {const} */ (['vouch', 'gossip', 'mine']),
  nicknames: () => /** @type {const} */ (['vouch', 'gossip', 'nicknames']),
  settings: () => /** @type {const} */ (['vouch', 'gossip', 'settings']),
  support: () => /** @type {const} */ (['vouch', 'gossip', 'support']),
});

/**
 * Every cache that can hold gossip cards: the Gossip list, the club feed (Phase 15B) and the
 * unified feed (Phase 25). A reaction or report must update all of them, not only the list.
 */
export const GOSSIP_HOLDING_KEYS = Object.freeze([
  gossipKeys.list(),
  /** @type {const} */ (['vouch', 'clubs', 'feed']),
  /** @type {const} */ (['vouch', 'feed']),
]);

/**
 * Replaces the copy of one gossip post wherever it sits in cached data (any depth), keeping
 * fields the answer does not carry (such as `kind` on feed items).
 * @param {unknown} data @param {{ id: string } & Record<string, unknown>} post
 * @returns {unknown}
 */
export function replaceGossipPost(data, post) {
  if (Array.isArray(data)) {
    let changed = false;
    const next = data.map((item) => {
      const value = replaceGossipPost(item, post);
      if (value !== item) changed = true;
      return value;
    });
    return changed ? next : data;
  }
  if (data && typeof data === 'object') {
    const record = /** @type {Record<string, unknown>} */ (data);
    if (record.id === post.id && 'reactions' in record) return { ...record, ...post };
    let changed = false;
    const entries = Object.entries(record).map(([key, value]) => {
      const replaced = replaceGossipPost(value, post);
      if (replaced !== value) changed = true;
      return /** @type {[string, unknown]} */ ([key, replaced]);
    });
    return changed ? Object.fromEntries(entries) : data;
  }
  return data;
}

/** @param {import('@tanstack/react-query').QueryClient} queryClient @param {{ id: string }} post */
function patchGossipEverywhere(queryClient, post) {
  for (const queryKey of GOSSIP_HOLDING_KEYS) {
    queryClient.setQueriesData({ queryKey }, (data) => replaceGossipPost(data, post));
  }
}

/** @param {import('@tanstack/react-query').QueryClient} queryClient */
function invalidateGossipEverywhere(queryClient) {
  for (const queryKey of GOSSIP_HOLDING_KEYS) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

/** Whether Gossip is on for me. */
export function useGossipEnabled() {
  return new Map(Object.entries(useFlags())).get(GOSSIP_FLAG) === true;
}

/** The label of the tab (`gossipName` from the server, default "Gossip"). */
export function useGossipName() {
  return useConfig().data?.gossipName ?? 'Gossip';
}

/**
 * What kind of problem an error is, for the screen to explain it.
 * @param {unknown} error
 * @returns {'restricted' | 'disabled' | 'consent' | 'tooNew' | 'cooldown' | 'dailyLimit' | 'offline' | 'error'}
 */
export function gossipErrorKind(error) {
  const code = /** @type {{ code?: string } | null} */ (error)?.code;
  switch (code) {
    case 'FEATURE_RESTRICTED':
      return 'restricted';
    case 'FEATURE_DISABLED':
      return 'disabled';
    case 'CONSENT_REQUIRED':
      return 'consent';
    case 'GOSSIP_ACCOUNT_TOO_NEW':
      return 'tooNew';
    case 'GOSSIP_COOLDOWN':
      return 'cooldown';
    case 'GOSSIP_DAILY_LIMIT':
      return 'dailyLimit';
    default:
      return error instanceof TypeError || code === 'NETWORK_ERROR' ? 'offline' : 'error';
  }
}

/** My Gossip choices, the consent state and the posting limits. */
export function useGossipSettings({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: gossipKeys.settings(),
    queryFn: () => getGossipSettings(client),
    enabled,
    retry: false,
  });
}

/** Hide Gossip from my feed (or show it again). */
export function useUpdateGossipSettings() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {boolean} hideFromFeed */
    mutationFn: (hideFromFeed) => putGossipSettings(client, { body: { hideFromFeed } }),
    onSuccess: (settings) => {
      queryClient.setQueryData(gossipKeys.settings(), settings);
    },
  });
}

/** Agree to the Gossip text the server expects, or withdraw (which deletes my posts). */
export function useGossipConsent() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: gossipKeys.all });
  const give = useMutation({
    /** @param {string} textVersion */
    mutationFn: (textVersion) => giveGossipConsent(client, { body: { textVersion } }),
    onSuccess: refresh,
  });
  const withdraw = useMutation({
    mutationFn: () => withdrawGossipConsent(client),
    onSuccess: refresh,
  });
  return { give, withdraw };
}

/**
 * The live posts of my college, newest first, as an infinite list. Phase 26: `campus: 'mine'`
 * keeps my campus's posts and those with no campus (College Hub).
 * @param {{ enabled?: boolean, campus?: 'mine' }} [options]
 */
export function useGossipPosts({ enabled = true, campus = undefined } = {}) {
  const { client } = useServices();
  const query = useInfiniteQuery({
    queryKey: gossipKeys.list(campus),
    initialPageParam: /** @type {string | undefined} */ (undefined),
    queryFn: ({ pageParam, signal }) =>
      listGossip(client, {
        query: /** @type {any} */ ({
          limit: 20,
          ...(campus ? { campus } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        }),
        signal,
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
    retry: false,
    staleTime: 15_000,
  });
  return { ...query, posts: query.data?.pages.flatMap((p) => p.items) ?? [] };
}

/** My own posts with their state; polled while any is still being checked. */
export function useMyGossipPosts({ enabled = true } = {}) {
  const { client } = useServices();
  const query = useInfiniteQuery({
    queryKey: gossipKeys.mine(),
    initialPageParam: /** @type {string | undefined} */ (undefined),
    queryFn: ({ pageParam, signal }) =>
      listMyGossipPosts(client, {
        query: /** @type {any} */ ({ limit: 20, ...(pageParam ? { cursor: pageParam } : {}) }),
        signal,
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
    retry: false,
    refetchInterval: (q) =>
      q.state.data?.pages.some((p) =>
        p.items.some((/** @type {any} */ i) => i.status === 'checking'),
      )
        ? 2000
        : false,
  });
  return { ...query, posts: query.data?.pages.flatMap((p) => p.items) ?? [] };
}

/** The nicknames I can post under. */
export function useGossipNicknames({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: gossipKeys.nicknames(),
    queryFn: () => listGossipNicknames(client),
    enabled,
    retry: false,
    staleTime: 5 * 60_000,
  });
}

/** Support resources for both sensitive topics (helplines and so on), from the server's configuration. */
export function useGossipSupport({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: gossipKeys.support(),
    queryFn: ({ signal }) => getGossipSupport(client, { signal }),
    enabled,
    staleTime: 10 * 60_000,
  });
}

/**
 * Live hints while typing: the same name, number and link checks as posting, nothing more.
 * Debounced, sent with PUT (no request record), and the text is never kept after the answer.
 * @param {string} text @param {{ enabled?: boolean, delayMs?: number }} [options]
 * @returns {{ rule: string, hold: boolean }[]}
 */
export function useGossipHints(text, { enabled = true, delayMs = 600 } = {}) {
  const { client } = useServices();
  const [issues, setIssues] = useState(/** @type {{ rule: string, hold: boolean }[]} */ ([]));
  const latest = useRef(0);
  useEffect(() => {
    if (!enabled || text.trim().length < 3) {
      setIssues([]);
      return undefined;
    }
    const mine = (latest.current += 1);
    const timer = setTimeout(() => {
      precheckGossip(client, { body: { body: text } })
        .then((answer) => {
          if (latest.current === mine) setIssues(answer.issues);
        })
        .catch(() => {
          if (latest.current === mine) setIssues([]);
        });
    }, delayMs);
    return () => clearTimeout(timer);
  }, [client, text, enabled, delayMs]);
  return issues;
}

/** @returns {string} A v7-shaped id for a new post (the idempotency key). */
const newPostId = () => {
  const bytes = new Uint8Array(16);
  /** @type {any} */ (globalThis).crypto.getRandomValues(bytes);
  const time = BigInt(Date.now());
  bytes.set(
    [40, 32, 24, 16, 8, 0].map((shift) => Number((time >> BigInt(shift)) & 0xffn)),
    0,
  );
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

/**
 * Posts anonymously. The result says what happened (`checking`, `not_published`, ...) and may
 * carry support resources. The same post id is kept while a retry is possible.
 */
export function useCreateGossipPost() {
  const { client, newId } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ nickname: string, body: string, postId?: string }} input */
    mutationFn: (input) =>
      createGossipPost(client, {
        body: {
          postId: input.postId ?? (newId ?? newPostId)(),
          nickname: input.nickname,
          body: input.body,
        },
      }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: gossipKeys.mine() });
    },
  });
}

/** Deletes my own post. */
export function useDeleteGossipPost() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {string} id */
    mutationFn: (id) => deleteGossipPost(client, { params: { id } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: gossipKeys.all });
    },
  });
}

/** Reacts (one per post; another replaces it) or removes my reaction. */
export function useGossipReaction() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  /** @param {any} post */
  const refresh = (post) => {
    if (post && typeof post.id === 'string') patchGossipEverywhere(queryClient, post);
    invalidateGossipEverywhere(queryClient);
  };
  const react = useMutation({
    /** @param {{ id: string, reaction: 'laugh' | 'fire' | 'wow' | 'coffee' | 'eyes' }} input */
    mutationFn: ({ id, reaction }) =>
      putGossipReaction(client, { params: { id }, body: { reaction } }),
    onSuccess: refresh,
  });
  const clear = useMutation({
    /** @param {string} id */
    mutationFn: (id) => deleteGossipReaction(client, { params: { id } }),
    onSuccess: refresh,
  });
  return { react, clear };
}

/** Reports a post. The answer is always the same; the post leaves my list. */
export function useReportGossipPost() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ id: string, reason: string }} input */
    mutationFn: ({ id, reason }) =>
      reportGossipPost(client, { params: { id }, body: /** @type {any} */ ({ reason }) }),
    onSuccess: () => {
      invalidateGossipEverywhere(queryClient);
    },
  });
}

/**
 * Posting end to end for a composer: remembers the post id so a retry after a network error
 * does not post twice, and clears it after an answer.
 */
export function useGossipComposer() {
  const create = useCreateGossipPost();
  const pendingId = useRef(/** @type {string | null} */ (null));
  const submit = useCallback(
    /** @param {{ nickname: string, body: string }} input */
    async (input) => {
      pendingId.current ??= newPostId();
      const result = await create.mutateAsync({ ...input, postId: pendingId.current });
      pendingId.current = null;
      return result;
    },
    [create],
  );
  return { submit, isPending: create.isPending, reset: () => create.reset() };
}
