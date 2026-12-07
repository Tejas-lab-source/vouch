// @ts-check
/** Phase 20 (ADR 0080): the private-photo storage prefix. Never served by the CDN (ADR 0082). */
export const PRIVATE_PHOTO_PREFIX = 'private-photos/';

/** @typedef {'public' | 'private'} VisibilityMode */
/** @typedef {'full' | 'preview' | 'none'} ProfileView */

/**
 * The central decision (ADR 0083). Pure; the SQL that collects the facts is in the store.
 * Rules in order: self is full; an inactive profile, a banned person or a block pair is none
 * (existing rules win); a public profile is full; a private (or not-yet-chosen) profile is full
 * only to an active match, preview to everyone else.
 * @param {{ self: boolean, active: boolean, banned: boolean, blocked: boolean, matched: boolean, mode: VisibilityMode | null }} facts
 * @returns {ProfileView}
 */
export function decideView({ self, active, banned, blocked, matched, mode }) {
  if (self) return 'full';
  if (!active || banned || blocked) return 'none';
  if (mode === 'public') return 'full';
  return matched ? 'full' : 'preview';
}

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
