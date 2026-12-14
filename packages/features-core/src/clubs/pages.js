// @ts-check
import {
  cancelClubHandover,
  createClubInvite,
  createClubPageUpload,
  listClubEvents,
  nominateClubSuccessor,
  getClubTeam,
  listClubDirectory,
  listClubMembers,
  pinClubPost,
  redeemClubInvite,
  removeClubMember,
  renewClubMember,
  revokeClubInvite,
  setClubNotify,
  unpinClubPost,
  updateClubPage,
} from '@vouch/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CLUB_COVER, fitsClubCover } from '@vouch/domain';
import { useFlags, useServices } from '../react.jsx';
import { clubKeys, uploadClubImage } from './index.js';

/**
 * Phase 26 (stage D): the club directory and club pages for web and mobile. A member shows as a
 * first name, title and badge only; posts never name their author.
 */

/** The flag behind the directory, club pages, campus follows and members. */
export const CLUBS_V1_FLAG = 'clubs.v1';

/** Whether club pages are on for me (`GET /v1/config` → `flags["clubs.v1"]`). */
export function useClubsV1Enabled() {
  return new Map(Object.entries(useFlags())).get(CLUBS_V1_FLAG) === true;
}

export const clubPageKeys = Object.freeze({
  /** @param {object} filters */
  directory: (filters) => /** @type {const} */ (['vouch', 'clubs', 'directory', filters]),
  /** @param {string} ref */
  team: (ref) => /** @type {const} */ (['vouch', 'clubs', 'team', ref]),
  /** @param {string} clubId */
  members: (clubId) => /** @type {const} */ (['vouch', 'clubs', 'members', clubId]),
  /** @param {string} clubId @param {'upcoming' | 'past'} when */
  events: (clubId, when) => /** @type {const} */ (['vouch', 'clubs', 'events', clubId, when]),
});

/** The directory's sort orders, in menu order. */
export const CLUB_SORTS = /** @type {const} */ (['popular', 'active', 'new']);

/** The club page tabs, in order. */
export const CLUB_PAGE_TABS = /** @type {const} */ (['posts', 'events', 'team', 'about']);

/**
 * The tabs a viewer sees: everyone gets the four; a club admin also gets "Manage".
 * @param {{ myRole: 'admin' | 'editor' | null } | null | undefined} page
 * @returns {string[]}
 */
export const clubPageTabs = (page) =>
  page?.myRole === 'admin' ? [...CLUB_PAGE_TABS, 'manage'] : [...CLUB_PAGE_TABS];

/**
 * What I may do on a club page (the server checks again).
 * @param {{ myRole: 'admin' | 'editor' | null, status: 'unclaimed' | 'active' } | null | undefined} page
 */
export const clubPageRights = (page) => ({
  post: page?.myRole === 'admin' || page?.myRole === 'editor',
  pin: page?.myRole === 'admin',
  edit: page?.myRole === 'admin',
  manage: page?.myRole === 'admin',
  claim: page?.status === 'unclaimed',
});

/**
 * Directory filters as sent: empty values dropped.
 * @param {{ q?: string, category?: string | null, sort?: string, recruiting?: boolean, campus?: 'mine' | 'all' }} f
 */
export function directoryQuery(f) {
  /** @type {Record<string, string>} */
  const q = {};
  if (f.q?.trim()) q.q = f.q.trim();
  if (f.category) q.category = f.category;
  if (f.sort && f.sort !== 'popular') q.sort = f.sort;
  if (f.recruiting) q.recruiting = 'true';
  if (f.campus === 'all') q.campus = 'all';
  return q;
}

/** @param {Parameters<typeof directoryQuery>[0]} filters */
export function useClubDirectory(filters = {}) {
  const { client } = useServices();
  const enabled = useClubsV1Enabled();
  const query = directoryQuery(filters);
  const result = useInfiniteQuery({
    queryKey: clubPageKeys.directory(query),
    initialPageParam: /** @type {string | undefined} */ (undefined),
    queryFn: ({ pageParam, signal }) =>
      listClubDirectory(client, {
        query: /** @type {any} */ ({
          ...query,
          limit: 24,
          ...(pageParam ? { cursor: pageParam } : {}),
        }),
        signal,
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });
  return { ...result, clubs: result.data?.pages.flatMap((p) => p.items) ?? [] };
}

/** The Team tab. @param {string} ref  a club id or slug */
export function useClubTeam(ref) {
  const { client } = useServices();
  return useQuery({
    queryKey: clubPageKeys.team(ref),
    queryFn: ({ signal }) => getClubTeam(client, { params: { id: ref }, signal }),
    enabled: Boolean(ref) && useClubsV1Enabled(),
  });
}

/** Refreshes everything a club page shows. @param {import('@tanstack/react-query').QueryClient} qc */
const refreshClubs = (qc) => qc.invalidateQueries({ queryKey: clubKeys.all });

/** Notifications for a club I follow. */
export function useSetClubNotify() {
  const { client } = useServices();
  const qc = useQueryClient();
  return useMutation({
    /** @param {{ clubId: string, notify: boolean }} v */
    mutationFn: ({ clubId, notify }) =>
      setClubNotify(client, { params: { id: clubId }, body: { notify } }),
    onSettled: () => refreshClubs(qc),
  });
}

/** Pin or unpin a post on the club page (club admins). */
export function usePinClubPost() {
  const { client } = useServices();
  const qc = useQueryClient();
  return useMutation({
    /** @param {{ clubId: string, postId: string, pinned: boolean }} v */
    mutationFn: ({ clubId, postId, pinned }) =>
      (pinned ? pinClubPost : unpinClubPost)(client, { params: { id: clubId, postId } }),
    onSettled: () => refreshClubs(qc),
  });
}

/** Edit the page details (club admins). */
export function useUpdateClubPage() {
  const { client } = useServices();
  const qc = useQueryClient();
  return useMutation({
    /** @param {{ clubId: string, details: Record<string, unknown> }} v */
    mutationFn: ({ clubId, details }) =>
      updateClubPage(client, { params: { id: clubId }, body: /** @type {any} */ (details) }),
    onSettled: () => refreshClubs(qc),
  });
}

/**
 * Phase 26 follow-up: refuses a cover before uploading it when the prepared image is too big or
 * not a wide banner (the server checks again after the photo check). The error's `code` is
 * `cover_too_large` or `cover_shape`. @param {import('../photos/index.js').PreparedImage} image
 */
export function checkClubCover(image) {
  if (image.sizeBytes > CLUB_COVER.maxBytes) {
    throw Object.assign(new Error('cover too large'), { code: 'cover_too_large' });
  }
  if (image.width && image.height && !fitsClubCover({ width: image.width, height: image.height })) {
    throw Object.assign(new Error('cover is not a wide banner'), { code: 'cover_shape' });
  }
}

/**
 * Phase 26 follow-up: uploads a new logo or cover (club admins); returns the upload id to save
 * with `useUpdateClubPage` (`logoUploadId` / `coverUploadId`). @param {string} clubId
 */
export function useClubPageUpload(clubId) {
  const { client, photoIo } = useServices();
  return useMutation({
    /** @param {{ purpose: 'club_logo' | 'club_cover', file: any, onProgress?: (f: number) => void }} input */
    mutationFn: ({ purpose, file, onProgress }) => {
      if (!photoIo) throw new Error('no photo io');
      return uploadClubImage({
        client,
        io: photoIo,
        file,
        onProgress,
        check: purpose === 'club_cover' ? checkClubCover : undefined,
        create: (f) =>
          createClubPageUpload(client, { params: { id: clubId }, body: { purpose, file: f } }),
      });
    },
  });
}

/** Members and open invites (club admins). @param {string} clubId @param {boolean} [enabled] */
export function useClubMembers(clubId, enabled = true) {
  const { client } = useServices();
  return useQuery({
    queryKey: clubPageKeys.members(clubId),
    queryFn: ({ signal }) => listClubMembers(client, { params: { id: clubId }, signal }),
    enabled: Boolean(clubId) && enabled,
  });
}

/** The member mutations of a club page (club admins; anyone may leave). @param {string} clubId */
export function useClubMemberActions(clubId) {
  const { client } = useServices();
  const qc = useQueryClient();
  const onSettled = () => refreshClubs(qc);
  return {
    invite: useMutation({
      /** @param {{ title?: string }} v */
      mutationFn: ({ title }) =>
        createClubInvite(client, { params: { id: clubId }, body: title ? { title } : {} }),
      onSettled,
    }),
    revoke: useMutation({
      /** @param {string} inviteId */
      mutationFn: (inviteId) => revokeClubInvite(client, { params: { id: clubId, inviteId } }),
      onSettled,
    }),
    remove: useMutation({
      /** @param {string} memberId */
      mutationFn: (memberId) => removeClubMember(client, { params: { id: clubId, memberId } }),
      onSettled,
    }),
    renew: useMutation({
      /** @param {string} memberId */
      mutationFn: (memberId) => renewClubMember(client, { params: { id: clubId, memberId } }),
      onSettled,
    }),
  };
}

/** Join a club as an editor with an invite code. */
export function useRedeemClubInvite() {
  const { client } = useServices();
  const qc = useQueryClient();
  return useMutation({
    /** @param {string} code */
    mutationFn: (code) => redeemClubInvite(client, { body: { code } }),
    onSettled: () => refreshClubs(qc),
  });
}

/** Whether a typed invite code looks right (8 letters/digits, an optional hyphen). @param {string} code */
export const isInviteCode = (code) => /^[A-Za-z2-9]{4}-?[A-Za-z2-9]{4}$/.test(code.trim());

// --- Phase 26 (stage E) ----------------------------------------------------------------------

/** A club's events (Phase 23 events it hosts), upcoming or past. @param {string} clubId @param {'upcoming' | 'past'} when */
export function useClubEvents(clubId, when) {
  const { client } = useServices();
  const enabled = useClubsV1Enabled();
  const result = useInfiniteQuery({
    queryKey: clubPageKeys.events(clubId, when),
    initialPageParam: /** @type {string | undefined} */ (undefined),
    queryFn: ({ pageParam, signal }) =>
      listClubEvents(client, {
        params: { id: clubId },
        query: /** @type {any} */ ({
          when,
          limit: 20,
          ...(pageParam ? { cursor: pageParam } : {}),
        }),
        signal,
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: enabled && Boolean(clubId),
  });
  return { ...result, events: result.data?.pages.flatMap((p) => p.items) ?? [] };
}

/** Hand the club to one of its editors, or withdraw that (club admins; staff decide). @param {string} clubId */
export function useClubHandover(clubId) {
  const { client } = useServices();
  const qc = useQueryClient();
  const onSettled = () => refreshClubs(qc);
  return {
    nominate: useMutation({
      /** @param {{ memberId: string, outgoing: 'editor' | 'leave' }} body */
      mutationFn: (body) => nominateClubSuccessor(client, { params: { id: clubId }, body }),
      onSettled,
    }),
    cancel: useMutation({
      mutationFn: () => cancelClubHandover(client, { params: { id: clubId } }),
      onSettled,
    }),
  };
}

/**
 * Whether a claim form is ready to send: a proof photo and a role; the note is optional.
 * @param {{ proofUploadId?: string | null, roleInClub?: string, coordinatorName?: string, coordinatorEmail?: string }} f
 */
export const claimReady = (f) =>
  Boolean(
    f.proofUploadId &&
    f.roleInClub?.trim() &&
    f.coordinatorName?.trim() &&
    /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.coordinatorEmail?.trim() ?? ''),
  );

/** Editors who could take the club over (the handover successor list). @param {Array<{ memberId: string, role: string, me: boolean }>} members */
export const handoverCandidates = (members) => members.filter((m) => m.role === 'editor' && !m.me);
