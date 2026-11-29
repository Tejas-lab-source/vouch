// @ts-check

/**
 * The appeal-only token from ACCOUNT_BANNED (Phase 15A, ADR 0035), kept in memory only: never
 * in storage, never in a URL. Lost when the app closes (signing in again issues a new one).
 */
let current = /** @type {string | null} */ (null);

/** @param {string | null} token */
export const setAppealToken = (token) => {
  current = token;
};
export const appealToken = () => current;
