// @ts-check
import {
  followClub,
  getFeedHighlights,
  getFeedV2,
  likePost,
  listFollowedClubs,
  savePost,
  unfollowClub,
  unlikePost,
  unsavePost,
} from '@vouch/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useFlags, useServices } from '../react.jsx';
import { clubKeys, patchPost } from './index.js';

/**
 * Phase 25 (ADRs 0122–0128): the redesigned feed for web and mobile, behind `feed.v2`. One list
 * mixed on the server, highlights (stories and the rail), likes (a count, never who), saves and
 * follows. Actions apply at once and roll back on failure.
 */

/** The flag that switches the Feed tab to the redesigned feed. */
export const FEED_V2_FLAG = 'feed.v2';

/** How often the "New posts" pill checks for new items. */
export const NEW_POSTS_POLL_MS = 60_000;

/**
 * Query keys. They sit under `['vouch', 'clubs', 'feed']`, so post patches and gossip reaction
 * patches reach them too.
 */
export const feedV2Keys = Object.freeze({
  /** @param {FeedTab} tab */
  list: (tab) => /** @type {const} */ (['vouch', 'clubs', 'feed', 'v2', tab]),
  highlights: () => /** @type {const} */ (['vouch', 'clubs', 'feed', 'highlights']),
  followed: () => /** @type {const} */ (['vouch', 'clubs', 'followed']),
});

/** @typedef {'for_you' | 'events' | 'clubs' | 'gossip'} FeedTab */

/** Whether the redesigned feed is on for me. */
export function useFeedV2Enabled() {
  const flags = new Map(Object.entries(useFlags()));
  return flags.get(FEED_V2_FLAG) === true && flags.get('club.feed') === true;
}

/**
 * Which tabs show (F5): Gossip only with gossip.v1; Events with events.v1 or when the feed
 * has club events (`hasClubEvents`, from what is already loaded).
 * @param {{ gossip: boolean, events: boolean, hasClubEvents?: boolean }} on
 * @returns {FeedTab[]}
 */
export function feedTabs(on) {
  return [
    'for_you',
    ...(on.events || on.hasClubEvents ? /** @type {const} */ (['events']) : []),
    'clubs',
    ...(on.gossip ? /** @type {const} */ (['gossip']) : []),
  ];
}

/**
 * Keeps the Events tab once club events have been seen. Without this, switching to Events (with
 * `events.v1` off) emptied the list while it loaded, the tab disappeared and the page bounced
 * back to For You.
 * @param {{ gossip: boolean, events: boolean, hasClubEvents?: boolean }} on
 * @returns {FeedTab[]}
 */
export function useFeedTabs(on) {
  const [sawClubEvents, setSawClubEvents] = useState(false);
  useEffect(() => {
    if (on.hasClubEvents) setSawClubEvents(true);
  }, [on.hasClubEvents]);
  const hasClubEvents = Boolean(on.hasClubEvents) || sawClubEvents;
  return useMemo(
    () => feedTabs({ gossip: on.gossip, events: on.events, hasClubEvents }),
    [on.gossip, on.events, hasClubEvents],
  );
}

/** The first page size of every tab. */
const FEED_PAGE_SIZE = 15;

/**
 * @param {import('@vouch/api-client').ApiClient} client @param {FeedTab} tab @param {number} pageSize
 * @returns {(ctx: { pageParam: string | undefined, signal: AbortSignal }) => Promise<any>}
 */
const feedPage =
  (client, tab, pageSize) =>
  ({ pageParam, signal }) =>
    getFeedV2(client, {
      query: /** @type {any} */ ({
        tab,
        limit: pageSize,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
      signal,
    });

/**
 * Loads the first page of the other tabs once the current one has loaded, so switching tabs
 * shows content at once instead of a skeleton.
 * @param {FeedTab[]} tabs @param {boolean} ready
 */
export function usePrefetchFeedTabs(tabs, ready) {
  const { client } = useServices();
  const queryClient = useQueryClient();
  const key = tabs.join(',');
  useEffect(() => {
    if (!ready) return;
    for (const tab of /** @type {FeedTab[]} */ (key.split(','))) {
      void queryClient.prefetchInfiniteQuery({
        queryKey: feedV2Keys.list(tab),
        initialPageParam: /** @type {string | undefined} */ (undefined),
        queryFn: feedPage(client, tab, FEED_PAGE_SIZE),
        staleTime: 30_000,
      });
    }
  }, [client, queryClient, key, ready]);
}

/**
 * One tab of the unified feed, as an infinite list.
 * @param {FeedTab} tab @param {{ pageSize?: number, enabled?: boolean }} [options]
 */
export function useFeedV2(tab, options = {}) {
  const { client } = useServices();
  const { pageSize = FEED_PAGE_SIZE, enabled = true } = options;
  const query = useInfiniteQuery({
    queryKey: feedV2Keys.list(tab),
    initialPageParam: /** @type {string | undefined} */ (undefined),
    queryFn: feedPage(client, tab, pageSize),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 30_000,
    enabled,
  });
  const seen = new Set();
  const items = (query.data?.pages ?? [])
    .flatMap((page) => /** @type {any[]} */ (page.items))
    .filter((item) => (seen.has(item.key) ? false : (seen.add(item.key), true)));
  return { ...query, items };
}

/**
 * Whether newer items exist than the top of the loaded list (the "New posts" pill). Checks
 * the first page every minute while the page is visible; never moves the list by itself.
 * @param {FeedTab} tab @param {string | undefined} topKey
 */
export function useNewPostsCheck(tab, topKey) {
  const { client } = useServices();
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    setFresh(false);
    if (!topKey) return undefined;
    let stopped = false;
    const timer = setInterval(async () => {
      if (/** @type {any} */ (globalThis).document?.visibilityState === 'hidden') return;
      try {
        const page = await getFeedV2(client, { query: /** @type {any} */ ({ tab, limit: 3 }) });
        const keys = page.items.map((/** @type {any} */ i) => i.key);
        if (!stopped && keys.length > 0 && !keys.includes(topKey)) setFresh(true);
      } catch {
        // Offline or flag off: no pill.
      }
    }, NEW_POSTS_POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [client, tab, topKey]);
  return fresh;
}

/** The stories row and the right rail. @param {{ enabled?: boolean }} [options] */
export function useFeedHighlights(options = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: feedV2Keys.highlights(),
    queryFn: ({ signal }) => getFeedHighlights(client, { signal }),
    staleTime: 60_000,
    enabled: options.enabled ?? true,
  });
}

/** The clubs I follow. */
export function useFollowedClubs() {
  const { client } = useServices();
  return useQuery({
    queryKey: feedV2Keys.followed(),
    queryFn: async ({ signal }) =>
      (await listFollowedClubs(client, { query: { limit: 50 }, signal })).items,
  });
}

/** Like or unlike a club post: a count only, never who (F6). */
export function useLikePost() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ postId: string, liked: boolean }} input */
    mutationFn: ({ postId, liked }) =>
      (liked ? likePost : unlikePost)(client, { params: { id: postId } }),
    onMutate: ({ postId, liked }) => {
      patchPost(queryClient, postId, (post) =>
        post.liked === liked
          ? post
          : { ...post, liked, likeCount: Math.max(0, (post.likeCount ?? 0) + (liked ? 1 : -1)) },
      );
    },
    onSuccess: (result, { postId }) => {
      patchPost(queryClient, postId, (post) => ({ ...post, ...result }));
    },
    onError: (_error, { postId, liked }) => {
      patchPost(queryClient, postId, (post) => ({
        ...post,
        liked: !liked,
        likeCount: Math.max(0, (post.likeCount ?? 0) + (liked ? -1 : 1)),
      }));
    },
  });
}

/** Save or unsave a post (allowed for pending profiles too). */
export function useSavePost() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ postId: string, saved: boolean }} input */
    mutationFn: ({ postId, saved }) =>
      (saved ? savePost : unsavePost)(client, { params: { id: postId } }),
    onMutate: ({ postId, saved }) => {
      patchPost(queryClient, postId, (post) => ({ ...post, saved }));
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: clubKeys.saved() });
    },
    onError: (_error, { postId, saved }) => {
      patchPost(queryClient, postId, (post) => ({ ...post, saved: !saved }));
    },
  });
}

/**
 * Sets `following` on every cached post of a club and on the club page.
 * @param {import('@tanstack/react-query').QueryClient} queryClient @param {string} clubId
 * @param {boolean} following @param {number} [followerCount]
 */
function patchFollowing(queryClient, clubId, following, followerCount) {
  queryClient.setQueriesData({ queryKey: clubKeys.all }, (data) =>
    setFollowingIn(data, clubId, following, followerCount),
  );
}

/**
 * Pure: marks posts of a club (`post.club.clubId`) and the club view (`clubId` + `muted`).
 * @param {unknown} data @param {string} clubId @param {boolean} following @param {number} [followerCount]
 * @returns {unknown}
 */
export function setFollowingIn(data, clubId, following, followerCount) {
  if (Array.isArray(data)) {
    let changed = false;
    const next = data.map((item) => {
      const value = setFollowingIn(item, clubId, following, followerCount);
      if (value !== item) changed = true;
      return value;
    });
    return changed ? next : data;
  }
  if (data && typeof data === 'object') {
    const record = /** @type {Record<string, any>} */ (data);
    if (record.postId && record.club?.clubId === clubId && 'following' in record) {
      return { ...record, following };
    }
    if (record.clubId === clubId && 'followerCount' in record && 'muted' in record) {
      return {
        ...record,
        following,
        followerCount: followerCount ?? Math.max(0, record.followerCount + (following ? 1 : -1)),
        ...(following ? { muted: false } : {}),
      };
    }
    let changed = false;
    const entries = Object.entries(record).map(([key, value]) => {
      const replaced = setFollowingIn(value, clubId, following, followerCount);
      if (replaced !== value) changed = true;
      return /** @type {[string, unknown]} */ ([key, replaced]);
    });
    return changed ? Object.fromEntries(entries) : data;
  }
  return data;
}

/** Follow or unfollow a club (F7). Following un-hides it. */
export function useFollowClub() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ clubId: string, following: boolean }} input */
    mutationFn: ({ clubId, following }) =>
      (following ? followClub : unfollowClub)(client, { params: { id: clubId } }),
    onMutate: ({ clubId, following }) => patchFollowing(queryClient, clubId, following),
    onSuccess: (result, { clubId }) => {
      patchFollowing(queryClient, clubId, result.following, result.followerCount);
      void queryClient.invalidateQueries({ queryKey: feedV2Keys.highlights() });
      void queryClient.invalidateQueries({ queryKey: feedV2Keys.followed() });
    },
    onError: (_error, { clubId, following }) => patchFollowing(queryClient, clubId, !following),
  });
}
