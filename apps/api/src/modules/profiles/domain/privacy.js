// @ts-check
/** Phase 20 (ADR 0080): the private-photo storage prefix. Never served by the CDN (ADR 0082). */
export const PRIVATE_PHOTO_PREFIX = 'private-photos/';

/** @typedef {import('@vouch/domain/visibility').VisibilityMode} VisibilityMode */
/** @typedef {import('@vouch/domain/visibility').ProfileView} ProfileView */

/**
 * The central decision (ADR 0083), now part of the shared visibility policy (Phase 27, ADR 0131):
 * self is full; an inactive profile, a banned person or a block pair is none; a public profile
 * is full; a private (or not-yet-chosen) profile is full only to an active match, preview to
 * everyone else. Pure; the SQL that collects the facts is in the store.
 */
export { profileView as decideView } from '@vouch/domain/visibility';

/**
 * The cover photo of a private profile: the owner's choice when it is still eligible, else the
 * eligible photo with the lowest position (ADR 0081).
 * @param {readonly { id: string, position: number }[]} eligible  Approved, enabled, face-matched.
 * @param {string | null | undefined} chosen
 * @returns {string | null}
 */
export function pickCover(eligible, chosen) {
  if (chosen && eligible.some((p) => p.id === chosen)) return chosen;
  const first = [...eligible].sort((a, b) => a.position - b.position)[0];
  return first?.id ?? null;
}
