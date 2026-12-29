// @ts-check
import { ApiError, getStudentStatus } from '@vouch/api-client';
import { useQuery } from '@tanstack/react-query';
import { useServices } from '../react.jsx';

/** Phase 30 (ADR 0139): the student-status query key. */
export const STUDENT_STATUS_KEY = /** @type {const} */ (['vouch', 'student-status']);

/**
 * Home tabs and pages kept for verified students (owner decision D1): Clubs and the Feed, the
 * College Hub, Events, Gossip, Radar and People Search. Face-verified accounts see the
 * "Upload student ID" explanation instead. The server refuses them as well
 * (STUDENT_VERIFICATION_REQUIRED), whatever the app shows.
 */
export const STUDENT_LOCKED_TABS = new Set([
  'feed',
  'clubs',
  'college',
  'events',
  'gossip',
  'radar',
  'search',
]);

/**
 * Whether the account is a verified student, from the server (never from the token's `sv` hint).
 * Signed-out callers pass `enabled: false`.
 * @param {{ enabled?: boolean }} [options]
 */
export function useStudentStatus({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: STUDENT_STATUS_KEY,
    enabled,
    queryFn: () => getStudentStatus(client),
    staleTime: 60_000,
  });
}

/**
 * Whether to show the locked explanation: only when the server said the account is not a
 * verified student (while loading or on an error the screen renders; the server still refuses).
 * @param {{ studentVerified: boolean } | undefined} status
 */
export const studentLocked = (status) => status?.studentVerified === false;

/** @param {unknown} error Whether a request failed because a student ID is needed. */
export const needsStudentId = (error) =>
  error instanceof ApiError && error.code === 'STUDENT_VERIFICATION_REQUIRED';
