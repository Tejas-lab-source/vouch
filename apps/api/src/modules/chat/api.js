// @ts-check

/**
 * Public in-process API of chat. Other modules call only this.
 * - `isActiveRecently(userId)`: whether the user had a live socket in the last minute. Only
 *   this coarse signal leaves chat (presence details never do).
 * - `admin`: the deck manager's staff API (Phase 22; admin wraps it with roles and audit).
 * - `meetAdmin`: Phase 34, Meet here places per campus (admin wraps it with roles; audited).
 * @param {{ presence: import('./ports.js').Presence, admin: any, meetAdmin: any }} handlers
 */
export function createChatApi({ presence, admin, meetAdmin }) {
  return {
    isActiveRecently: (/** @type {string} */ userId) => presence.isOnline(userId),
    admin,
    meetAdmin,
  };
}
