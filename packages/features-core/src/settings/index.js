// @ts-check
import {
  acceptNotice,
  deleteAccount,
  exportData,
  getChatSettings,
  getNoticeConsent,
  getNotificationPrefs,
  getPersonalisation,
  listDevices,
  listMyBlocks,
  logout,
  putChatSettings,
  putNotificationPrefs,
  putPersonalisation,
  resetRecommendations,
  revokeDevice,
  unblockUser,
} from '@vouch/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../react.jsx';

const PREFS = /** @type {const} */ (['vouch', 'notification-prefs']);
const BLOCKS = /** @type {const} */ (['vouch', 'blocks']);

/**
 * @typedef {{ pushMatches: boolean, pushMessages: boolean, pushLikesDigest: boolean, pushUpdates?: boolean, quietHours: { startMinute: number, endMinute: number } | null, timezone: string }} NotificationPrefs
 */

/** Push preferences and quiet hours. */
export function useNotificationPrefs() {
  const { client } = useServices();
  return useQuery({
    queryKey: PREFS,
    queryFn: async () => /** @type {NotificationPrefs} */ (await getNotificationPrefs(client)),
  });
}

/** Saves push preferences (the full set; the server validates the time zone). */
export function useUpdateNotificationPrefs() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {NotificationPrefs} body */
    mutationFn: (body) => putNotificationPrefs(client, { body }),
    onSuccess: (prefs) => queryClient.setQueryData(PREFS, prefs),
  });
}

/** "HH:MM" ↔ minutes after midnight, for quiet-hours inputs. */
export const minutesToTime = (/** @type {number} */ m) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** @param {string} value @returns {number | null} */
export function timeToMinutes(value) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [h, m] = [Number(match[1]), Number(match[2])];
  return h < 24 && m < 60 ? h * 60 + m : null;
}

const CHAT_SETTINGS = /** @type {const} */ (['vouch', 'chat-settings']);

/**
 * Chat privacy (Phase 14): "Share read receipts", off by default and reciprocal — you see
 * other people's read state only while you share yours, and only with people who share theirs.
 */
export function useChatSettings() {
  const { client } = useServices();
  return useQuery({
    queryKey: CHAT_SETTINGS,
    queryFn: async () =>
      /** @type {{ shareReadReceipts: boolean }} */ (await getChatSettings(client)),
  });
}

/** Saves the chat privacy settings; open conversations refetch their (now hidden or shown) read state. */
export function useUpdateChatSettings() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ shareReadReceipts: boolean }} body */
    mutationFn: (body) => putChatSettings(client, { body }),
    onSuccess: (settings) => {
      queryClient.setQueryData(CHAT_SETTINGS, settings);
      // Read state may now be shown or hidden: every conversation refetches its cursors.
      queryClient.setQueriesData({ queryKey: ['vouch', 'messages'] }, (/** @type {any} */ data) =>
        data ? { ...data, loaded: false } : data,
      );
      void queryClient.invalidateQueries({ queryKey: ['vouch', 'messages'] });
    },
  });
}

/** The people I blocked. */
export function useBlockedUsers() {
  const { client } = useServices();
  return useQuery({
    queryKey: BLOCKS,
    queryFn: async () =>
      /** @type {{ userId: string, name: string | null, blockedAt: string }[]} */ (
        (await listMyBlocks(client)).items
      ),
  });
}

/** Unblock someone (they leave the list at once; ended matches stay ended). */
export function useUnblock() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {string} userId */
    mutationFn: (userId) => unblockUser(client, { params: { userId } }),
    onSuccess: (_r, userId) =>
      queryClient.setQueryData(BLOCKS, (/** @type {any[] | undefined} */ list) =>
        list?.filter((b) => b.userId !== userId),
      ),
  });
}

/** My data export (DPDP access right), as the JSON the API returns. */
export function useExportData() {
  const { client } = useServices();
  return useMutation({ mutationFn: () => exportData(client) });
}

/**
 * Account actions: log out (this device), log out of every device (revoke the others, then this
 * one), and delete the account (signed out everywhere; erased within 30 days).
 */
export function useAccountActions() {
  const { client, session, queryClient } = /** @type {any} */ (useServices());
  const cache = useQueryClient();
  const endHere = async () => {
    await session.end();
    (queryClient ?? cache).clear();
  };
  const signOut = useMutation({
    mutationFn: async () => {
      await logout(client, { body: {} }).catch(() => {});
      await endHere();
    },
  });
  const signOutEverywhere = useMutation({
    mutationFn: async () => {
      const { items } = await listDevices(client);
      for (const device of items) {
        if (!device.current) await revokeDevice(client, { params: { id: device.id } });
      }
      await logout(client, { body: {} }).catch(() => {});
      await endHere();
    },
  });
  const remove = useMutation({
    mutationFn: async () => {
      await deleteAccount(client);
      await endHere();
    },
  });
  return { signOut, signOutEverywhere, deleteAccount: remove };
}

/**
 * Phase 15B (owner decision D10): whether I must agree to a new privacy notice, and agreeing.
 * The app asks once, at the next sign-in after the notice changes.
 */
export function useNoticeConsent() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  const state = useQuery({
    queryKey: ['vouch', 'notice-consent'],
    queryFn: () => getNoticeConsent(client),
    staleTime: Infinity,
  });
  const accept = useMutation({
    /** @param {string} noticeVersion */
    mutationFn: (noticeVersion) => acceptNotice(client, { body: { noticeVersion } }),
    onSuccess: (data) => queryClient.setQueryData(['vouch', 'notice-consent'], data),
  });
  return { state, accept };
}

const PERSONALISATION = /** @type {const} */ (['vouch', 'personalisation']);

/**
 * "Personalise my deck" (Phase 17, ADR 0060): on by default. Off ranks the deck from profiles
 * only and stops learning from the student's swipes.
 */
export function usePersonalisation() {
  const { client } = useServices();
  return useQuery({
    queryKey: PERSONALISATION,
    queryFn: async () => /** @type {{ personalise: boolean }} */ (await getPersonalisation(client)),
  });
}

/** Saves "Personalise my deck"; the deck is rebuilt on the server, so the cached one is dropped. */
export function useUpdatePersonalisation() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ personalise: boolean }} body */
    mutationFn: (body) => putPersonalisation(client, { body }),
    onSuccess: (settings) => queryClient.setQueryData(PERSONALISATION, settings),
  });
}

/** "Reset my recommendations": the server forgets what it learned from swipes. */
export function useResetRecommendations() {
  const { client } = useServices();
  return useMutation({ mutationFn: () => resetRecommendations(client) });
}
