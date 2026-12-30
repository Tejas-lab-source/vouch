// @ts-check
import {
  confirmUpload,
  createClubAccessUpload,
  createClubPost,
  createClubPostUpload,
  deleteClubPost,
  getClub,
  getFeed,
  getFeedPost,
  getMyClubAccess,
  listClubPosts,
  listClubs,
  listMutedClubs,
  listMyClubPosts,
  listSavedEvents,
  markInterested,
  muteClub,
  renewClubAccess,
  reportContent,
  requestClubAccess,
  unmarkInterested,
  unmuteClub,
  updateClubPost,
} from '@vouch/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFlags, useServices } from '../react.jsx';
import { sendMediaContent } from '../photos/index.js';

/**
 * Phase 15B: the club feed for web and mobile (ADRs 0043–0045). Posts show the club, never a
 * person; there are no comments, messages or follower counts.
 */

/** The query keys of the club feed. */
export const clubKeys = Object.freeze({
  all: /** @type {const} */ (['vouch', 'clubs']),
  /** @param {object} filters */
  feed: (filters) => /** @type {const} */ (['vouch', 'clubs', 'feed', filters]),
  /** @param {string} id */
  post: (id) => /** @type {const} */ (['vouch', 'clubs', 'post', id]),
  /** @param {string} id */
  club: (id) => /** @type {const} */ (['vouch', 'clubs', 'club', id]),
  /** @param {string} id @param {string} when */
  clubPosts: (id, when) => /** @type {const} */ (['vouch', 'clubs', 'club-posts', id, when]),
  saved: () => /** @type {const} */ (['vouch', 'clubs', 'saved']),
  muted: () => /** @type {const} */ (['vouch', 'clubs', 'muted']),
  access: () => /** @type {const} */ (['vouch', 'clubs', 'access']),
  /** @param {string} q */
  collegeClubs: (q) => /** @type {const} */ (['vouch', 'clubs', 'college', q]),
  /** @param {string} clubId */
  myPosts: (clubId) => /** @type {const} */ (['vouch', 'clubs', 'my-posts', clubId]),
});

/** The flag that shows the Feed tab and the "Get club access" row (owner decision D1). */
export const CLUB_FEED_FLAG = 'club.feed';

/** Whether the club feed is on for me (`GET /v1/config` → `flags["club.feed"]`). */
export function useClubFeedEnabled() {
  return new Map(Object.entries(useFlags())).get(CLUB_FEED_FLAG) === true;
}

/** Club categories with their string keys (for filters and the request form). */
export const CLUB_CATEGORIES = /** @type {const} */ ([
  ['tech', 'club.category.tech'],
  ['cultural', 'club.category.cultural'],
  ['dance_music', 'club.category.danceMusic'],
  ['sports', 'club.category.sports'],
  ['literary', 'club.category.literary'],
  ['entrepreneurship', 'club.category.entrepreneurship'],
  ['social_service', 'club.category.socialService'],
  ['other', 'club.category.other'],
]);

/** The Phase 15B categories: what users see while `clubs.v1` is off (Phase 26). */
export const LEGACY_CLUB_CATEGORIES = /** @type {const} */ ([
  ['debate', 'club.category.debate'],
  ['dance', 'club.category.dance'],
  ['music', 'club.category.music'],
  ['drama', 'club.category.drama'],
  ['tech', 'club.category.tech'],
  ['sports', 'club.category.sports'],
  ['cultural', 'club.category.cultural'],
  ['literary', 'club.category.literary'],
  ['social_service', 'club.category.socialService'],
  ['other', 'club.category.other'],
]);

/**
 * The categories to offer (filters, the request form): the Phase 26 list while `clubs.v1` is on,
 * otherwise the Phase 15B one, exactly as before.
 * @param {Record<string, boolean> | undefined} flags
 */
export const clubCategoriesFor = (flags) =>
  new Map(Object.entries(flags ?? {})).get('clubs.v1') === true
    ? CLUB_CATEGORIES
    : LEGACY_CLUB_CATEGORIES;

/** The categories to offer for my flags. */
export function useClubCategories() {
  return clubCategoriesFor(useFlags());
}

/**
 * The string key of any category value (current or Phase 15B).
 * @param {string} value
 */
export const clubCategoryKey = (value) =>
  [...CLUB_CATEGORIES, ...LEGACY_CLUB_CATEGORIES].find(([v]) => v === value)?.[1] ??
  'club.category.other';

/** The link a post is shared with (opens the post in the app or on the web). @param {string} webOrigin @param {string} postId */
export const postShareUrl = (webOrigin, postId) =>
  `${webOrigin.replace(/\/+$/, '')}/feed/posts/${encodeURIComponent(postId)}`;

/**
 * How an event's time reads on a card, in the viewer's locale and time zone.
 * @param {{ startsAt: string, endsAt: string | null }} event @param {string} [locale]
 */
export function eventWhen(event, locale) {
  const start = new Date(event.startsAt);
  const day = start.toLocaleDateString(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const time = start.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  if (!event.endsAt) return `${day}, ${time}`;
  const end = new Date(event.endsAt);
  const sameDay = end.toDateString() === start.toDateString();
  const endText = sameDay
    ? end.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
    : end.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  return `${day}, ${time} – ${endText}`;
}

// --- reading ----------------------------------------------------------------------------------

/**
 * The feed: pinned (first page), then upcoming events, then updates, as an infinite list.
 * @param {{ kind?: 'event' | 'update', category?: string, scope?: 'all' | 'college', pageSize?: number }} [filters]
 */
export function useFeed(filters = {}) {
  const { client } = useServices();
  const { pageSize = 20, ...rest } = filters;
  const query = useInfiniteQuery({
    queryKey: clubKeys.feed(rest),
    initialPageParam: /** @type {string | undefined} */ (undefined),
    queryFn: ({ pageParam, signal }) =>
      getFeed(client, {
        query: /** @type {any} */ ({
          limit: pageSize,
          ...rest,
          ...(pageParam ? { cursor: pageParam } : {}),
        }),
        signal,
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 30_000,
  });
  const pages = query.data?.pages ?? [];
  return {
    ...query,
    pinned: pages[0]?.pinned ?? [],
    // Phase 19: approved Gossip posts, first page only, each shown as a distinct card.
    gossip: /** @type {any[]} */ (/** @type {any} */ (pages[0])?.gossip ?? []),
    // Phase 23: a few upcoming events (first page only; none when I hid them in settings).
    events: /** @type {any[]} */ (/** @type {any} */ (pages[0])?.events ?? []),
    posts: pages.flatMap((page) => page.items),
  };
}

/** One post (a shared link). @param {string} postId */
export function useFeedPost(postId) {
  const { client } = useServices();
  return useQuery({
    queryKey: clubKeys.post(postId),
    queryFn: ({ signal }) => getFeedPost(client, { params: { id: postId }, signal }),
    enabled: Boolean(postId),
  });
}

/** A club page's header. @param {string} clubId */
export function useClub(clubId) {
  const { client } = useServices();
  return useQuery({
    queryKey: clubKeys.club(clubId),
    queryFn: ({ signal }) => getClub(client, { params: { id: clubId }, signal }),
    enabled: Boolean(clubId),
  });
}

/** A club page's upcoming events, past events, updates or (Phase 26) all posts, pin first. @param {string} clubId @param {'upcoming' | 'past' | 'updates' | 'posts'} when */
export function useClubPosts(clubId, when) {
  const { client } = useServices();
  const query = useInfiniteQuery({
    queryKey: clubKeys.clubPosts(clubId, when),
    initialPageParam: /** @type {string | undefined} */ (undefined),
    queryFn: ({ pageParam, signal }) =>
      listClubPosts(client, {
        params: { id: clubId },
        query: { when, limit: 20, ...(pageParam ? { cursor: pageParam } : {}) },
        signal,
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: Boolean(clubId),
  });
  return { ...query, posts: query.data?.pages.flatMap((page) => page.items) ?? [] };
}

/** Posts I marked "Interested" or saved. */
export function useSavedEvents() {
  const { client } = useServices();
  const query = useInfiniteQuery({
    queryKey: clubKeys.saved(),
    initialPageParam: /** @type {string | undefined} */ (undefined),
    queryFn: ({ pageParam, signal }) =>
      listSavedEvents(client, {
        query: { limit: 20, ...(pageParam ? { cursor: pageParam } : {}) },
        signal,
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  return { ...query, posts: query.data?.pages.flatMap((page) => page.items) ?? [] };
}

/** The clubs I hid. */
export function useMutedClubs() {
  const { client } = useServices();
  return useQuery({
    queryKey: clubKeys.muted(),
    queryFn: async ({ signal }) =>
      (await listMutedClubs(client, { query: { limit: 50 }, signal })).items,
  });
}

// --- my actions -------------------------------------------------------------------------------

/**
 * Replaces one club post wherever it sits in a cached value (feed v1 pages, feed v2 items and
 * highlights, club pages, saved, the post itself). Pure: returns the same value when nothing
 * changed.
 * @param {unknown} data @param {string} postId @param {(post: any) => any} change
 * @returns {unknown}
 */
export function patchPostIn(data, postId, change) {
  if (Array.isArray(data)) {
    let changed = false;
    const next = data.map((item) => {
      const value = patchPostIn(item, postId, change);
      if (value !== item) changed = true;
      return value;
    });
    return changed ? next : data;
  }
  if (data && typeof data === 'object') {
    const record = /** @type {Record<string, unknown>} */ (data);
    if (record.postId === postId && 'club' in record) return change(record);
    let changed = false;
    const entries = Object.entries(record).map(([key, value]) => {
      const replaced = patchPostIn(value, postId, change);
      if (replaced !== value) changed = true;
      return /** @type {[string, unknown]} */ ([key, replaced]);
    });
    return changed ? Object.fromEntries(entries) : data;
  }
  return data;
}

/**
 * Updates one post wherever it is cached.
 * @param {import('@tanstack/react-query').QueryClient} queryClient @param {string} postId
 * @param {(post: any) => any} change
 */
export function patchPost(queryClient, postId, change) {
  queryClient.setQueriesData({ queryKey: clubKeys.all }, (data) =>
    patchPostIn(data, postId, change),
  );
}

/** "Interested" (events) or save (updates), applied at once and rolled back on failure. */
export function useInterest() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ postId: string, interested: boolean }} input */
    mutationFn: ({ postId, interested }) =>
      (interested ? markInterested : unmarkInterested)(client, { params: { id: postId } }),
    onMutate: ({ postId, interested }) => {
      patchPost(queryClient, postId, (post) => ({
        ...post,
        interested,
        interestCount: Math.max(0, post.interestCount + (interested ? 1 : -1)),
      }));
    },
    onSuccess: (result, { postId }) => {
      patchPost(queryClient, postId, (post) => ({ ...post, ...result }));
      void queryClient.invalidateQueries({ queryKey: clubKeys.saved() });
    },
    onError: (_error, { postId, interested }) => {
      patchPost(queryClient, postId, (post) => ({
        ...post,
        interested: !interested,
        interestCount: Math.max(0, post.interestCount + (interested ? -1 : 1)),
      }));
    },
  });
}

/** "Hide this club" and "Show again". */
export function useMuteClub() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ clubId: string, muted: boolean }} input */
    mutationFn: ({ clubId, muted }) =>
      (muted ? muteClub : unmuteClub)(client, { params: { id: clubId } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: clubKeys.all }),
  });
}

/** Report a post or a club (no person is named: posters are anonymous). */
export function useReportContent() {
  const { client } = useServices();
  return useMutation({
    /** @param {NonNullable<Parameters<typeof reportContent>[1]>['body']} body */
    mutationFn: (body) => reportContent(client, { body }),
  });
}

// --- club access ------------------------------------------------------------------------------

/** My club access: requests (with reasons), grants, the guidelines version and eligibility. */
export function useMyClubAccess() {
  const { client } = useServices();
  return useQuery({
    queryKey: clubKeys.access(),
    queryFn: ({ signal }) => getMyClubAccess(client, { signal }),
  });
}

/** The clubs of my college, for the request picker. @param {string} q */
export function useCollegeClubs(q) {
  const { client } = useServices();
  return useQuery({
    queryKey: clubKeys.collegeClubs(q),
    queryFn: async ({ signal }) =>
      (await listClubs(client, { query: { limit: 20, ...(q ? { q } : {}) }, signal })).items,
  });
}

/**
 * Prepares, uploads and confirms one image for a club purpose; returns its upload id.
 * `check` may refuse the prepared image before anything is uploaded (it throws).
 * @param {{ client: any, io: import('../photos/index.js').PhotoIo, file: any, create: (file: { contentType: 'image/jpeg' | 'image/png' | 'image/webp', sizeBytes: number }) => Promise<any>, onProgress?: (fraction: number) => void, check?: (image: import('../photos/index.js').PreparedImage) => void }} input
 */
export async function uploadClubImage({ client, io, file, create, onProgress = () => {}, check }) {
  const image = await io.prepare(file);
  check?.(image);
  const target = await create({ contentType: image.contentType, sizeBytes: image.sizeBytes });
  onProgress(0);
  await sendMediaContent(client, target.uploadId, image);
  onProgress(1);
  await confirmUpload(client, { params: { id: target.uploadId }, body: {} });
  return /** @type {string} */ (target.uploadId);
}

/** Uploads a proof or a logo for a club access request. */
export function useClubAccessUpload() {
  const { client, photoIo } = useServices();
  return useMutation({
    /** @param {{ purpose: 'club_proof' | 'club_logo', file: any, onProgress?: (f: number) => void }} input */
    mutationFn: ({ purpose, file, onProgress }) => {
      if (!photoIo) throw new Error('no photo io');
      return uploadClubImage({
        client,
        io: photoIo,
        file,
        onProgress,
        create: (f) => createClubAccessUpload(client, { body: { purpose, file: f } }),
      });
    },
  });
}

/** Ask for club access (a Turnstile token is required). */
export function useRequestClubAccess() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {NonNullable<Parameters<typeof requestClubAccess>[1]>['body']} body */
    mutationFn: (body) => requestClubAccess(client, { body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: clubKeys.access() }),
  });
}

/** Renew a grant in its last 30 days. */
export function useRenewClubAccess() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {NonNullable<Parameters<typeof renewClubAccess>[1]>['body']} body */
    mutationFn: (body) => renewClubAccess(client, { body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: clubKeys.access() }),
  });
}

// --- poster tools -----------------------------------------------------------------------------

/** The posts of a club I post for, with their status and staff reasons. @param {string} clubId */
export function useMyClubPosts(clubId) {
  const { client } = useServices();
  const query = useInfiniteQuery({
    queryKey: clubKeys.myPosts(clubId),
    initialPageParam: /** @type {string | undefined} */ (undefined),
    queryFn: ({ pageParam, signal }) =>
      listMyClubPosts(client, {
        query: { clubId, limit: 20, ...(pageParam ? { cursor: pageParam } : {}) },
        signal,
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: Boolean(clubId),
  });
  return { ...query, posts: query.data?.pages.flatMap((page) => page.items) ?? [] };
}

/** Uploads a post image for a club I post for. @param {string} clubId */
export function usePostImageUpload(clubId) {
  const { client, photoIo } = useServices();
  return useMutation({
    /** @param {{ file: any, onProgress?: (f: number) => void }} input */
    mutationFn: ({ file, onProgress }) => {
      if (!photoIo) throw new Error('no photo io');
      return uploadClubImage({
        client,
        io: photoIo,
        file,
        onProgress,
        create: (f) => createClubPostUpload(client, { params: { id: clubId }, body: { file: f } }),
      });
    },
  });
}

/** Create, edit and delete posts of a club I post for. @param {string} clubId */
export function useClubPostActions(clubId) {
  const { client } = useServices();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: clubKeys.all });
  const create = useMutation({
    /** @param {NonNullable<Parameters<typeof createClubPost>[1]>['body']} body */
    mutationFn: (body) => createClubPost(client, { params: { id: clubId }, body }),
    onSuccess: refresh,
  });
  const update = useMutation({
    /** @param {{ postId: string, body: NonNullable<Parameters<typeof updateClubPost>[1]>['body'] }} input */
    mutationFn: ({ postId, body }) =>
      updateClubPost(client, { params: { id: clubId, postId }, body }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    /** @param {string} postId */
    mutationFn: (postId) => deleteClubPost(client, { params: { id: clubId, postId } }),
    onSuccess: refresh,
  });
  return { create, update, remove };
}
