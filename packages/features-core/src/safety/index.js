// @ts-check
import {
  acknowledgeWarning,
  blockUser,
  completeFaceCheck,
  createFaceCheckWebLink,
  exportConversation,
  getAppealStatus,
  getMyVerificationRequest,
  giveBiometricConsent,
  keys,
  listMyWarnings,
  reportUser,
  startFaceCheck,
  submitAppeal,
  submitGrievance,
  withdrawBiometricConsent,
} from '@vouch/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { removeCard } from '../deck/index.js';
import { useServices } from '../react.jsx';

/** Report a user (Phase 10 API). Reporting does not block; screens offer both. */
export function useReport() {
  const { client } = useServices();
  return useMutation({
    /** @param {NonNullable<Parameters<typeof reportUser>[1]>['body']} body */
    mutationFn: (body) => reportUser(client, { body }),
  });
}

/**
 * Block a user: they leave the deck and the match list at once, and both lists are refetched.
 */
export function useBlock() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {string} targetId  The other user's public id. */
    mutationFn: (targetId) => blockUser(client, { body: { targetId } }),
    onSuccess: (_result, targetId) => {
      queryClient.setQueryData(keys.deck(), (/** @type {any} */ deck) =>
        removeCard(deck, targetId),
      );
      void queryClient.invalidateQueries({ queryKey: keys.matches() });
      void queryClient.invalidateQueries({ queryKey: keys.conversations() });
    },
  });
}

// --- Phase 15A, Stage 4 (ADRs 0033–0035) --------------------------------------------------

export const WARNINGS_KEY = /** @type {const} */ (['vouch', 'warnings']);
export const VERIFICATION_REQUEST_KEY = /** @type {const} */ (['vouch', 'verification-request']);

/** Warnings the user has not acknowledged yet (the banner shows the oldest first). */
export function useWarnings() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: WARNINGS_KEY, queryFn: () => listMyWarnings(client) });
  const acknowledge = useMutation({
    /** @param {string} id */
    mutationFn: (id) => acknowledgeWarning(client, { params: { id }, body: {} }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: WARNINGS_KEY }),
  });
  const pending = unacknowledged(list.data?.items ?? []);
  return { list, pending, acknowledge };
}

/**
 * @typedef {{ warningId: string, reason: string, createdAt: string, acknowledgedAt: string | null }} Warning
 */

/**
 * The warnings still to show, oldest first.
 * @param {readonly Warning[]} items
 * @returns {Warning[]}
 */
export const unacknowledged = (items) =>
  items
    .filter((w) => w.acknowledgedAt === null)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

/** A moderator's request for a live face check, and the separate biometric consent. */
export function useVerificationRequest() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  const request = useQuery({
    queryKey: VERIFICATION_REQUEST_KEY,
    queryFn: () => getMyVerificationRequest(client),
  });
  const consent = useMutation({
    /** @param {string} noticeVersion */
    mutationFn: (noticeVersion) => giveBiometricConsent(client, { body: { noticeVersion } }),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: VERIFICATION_REQUEST_KEY });
  const startFace = useMutation({ mutationFn: () => startFaceCheck(client, { body: {} }) });
  const finishFace = useMutation({
    /** @param {{ id: string, simulate?: 'pass' | 'spoof' | 'other_face' }} input */
    mutationFn: ({ id, simulate }) =>
      completeFaceCheck(client, { params: { id }, body: simulate ? { simulate } : {} }),
    onSuccess: refresh,
  });
  // The phone's fallback: the same check on the web, by a single-use link (ADR 0032).
  const webLink = useMutation({ mutationFn: () => createFaceCheckWebLink(client, { body: {} }) });
  const open = request.data?.request?.status === 'open' ? request.data.request : null;
  return { request, open, consent, startFace, finishFace, webLink, refresh };
}

/**
 * A ban appeal with the appeal-only token from ACCOUNT_BANNED (no session). The token lives
 * only in memory on the appeal screen.
 * @param {string | null} token
 */
export function useAppeal(token) {
  const { client } = useServices();
  const queryClient = useQueryClient();
  const key = ['vouch', 'appeal', token ?? ''];
  const status = useQuery({
    queryKey: key,
    enabled: Boolean(token),
    retry: false,
    queryFn: () => getAppealStatus(client, { body: { token: token ?? '' } }),
  });
  const submit = useMutation({
    /** @param {string} statement */
    mutationFn: (statement) =>
      submitAppeal(client, { body: { token: token ?? '', statement: statement.trim() } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  return { status, submit };
}

/** The appeal-only token in an ACCOUNT_BANNED error, if any. @param {unknown} error */
export function appealTokenOf(error) {
  const e = /** @type {any} */ (error);
  if (e?.code !== 'ACCOUNT_BANNED') return null;
  const token = e.details?.appealToken;
  return typeof token === 'string' && token.length >= 20 ? token : null;
}

/**
 * The conversation as plain text, for keeping as evidence (victim help).
 * @param {{ conversationId: string, exportedAt: string, otherName: string | null, messages: readonly { seq: number, from: 'me' | 'them', body: string, createdAt: string }[] }} exported
 * @param {{ me: string, them: string }} labels
 */
export function conversationAsText(exported, labels) {
  const them = exported.otherName ?? labels.them;
  const lines = exported.messages.map(
    (m) => `[${m.createdAt}] ${m.from === 'me' ? labels.me : them}: ${m.body}`,
  );
  return [
    `Vouch conversation ${exported.conversationId}`,
    `Downloaded ${exported.exportedAt}`,
    '',
    ...lines,
    '',
  ].join('\n');
}

/** Downloads one's own conversation (victim help). */
export function useConversationExport() {
  const { client } = useServices();
  return useMutation({
    /** @param {string} conversationId */
    mutationFn: (conversationId) => exportConversation(client, { params: { id: conversationId } }),
  });
}

/** The public grievance and takedown form (Phase 15A, ADR 0037): no account needed. */
export function useGrievance() {
  const { client } = useServices();
  return useMutation({
    /** @param {NonNullable<Parameters<typeof submitGrievance>[1]>['body']} body */
    mutationFn: (body) => submitGrievance(client, { body }),
  });
}

/**
 * Withdraws the biometric consent (Phase 15A). The screen warns first; a student-ID account
 * is then signed out and verifies again.
 */
export function useWithdrawBiometric() {
  const { client } = useServices();
  return useMutation({ mutationFn: () => withdrawBiometricConsent(client) });
}
