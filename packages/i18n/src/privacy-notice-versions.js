// @ts-check

/**
 * The privacy-notice versions this build ships, without their text (Phase 15B, ADR 0047): the
 * sign-in screen asks for consent only for a version it can show, and loads the text itself
 * only when the student opens it. Kept equal to the keys of `PRIVACY_NOTICES` by a test.
 */
export const SHIPPED_PRIVACY_NOTICES = Object.freeze([
  '2026-11-draft',
  '2026-12-draft',
  '2026-12-draft-2',
  '2026-12-draft-3',
  '2026-12-draft-4',
  '2026-12-draft-5',
]);

/** @param {string | null | undefined} version */
export const isShippedNotice = (version) =>
  typeof version === 'string' && SHIPPED_PRIVACY_NOTICES.includes(version);
