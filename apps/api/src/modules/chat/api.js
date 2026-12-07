// @ts-check

/**
 * Public in-process API of chat. Other modules call only this.
 * - `isActiveRecently(userId)`: whether the user had a live socket in the last minute. Only
 *   this coarse signal leaves chat (presence details never do).
 * - `admin`: the deck manager's staff API (Phase 22; admin wraps it with roles and audit).
 * @param {{ presence: import('./ports.js').Presence, admin: any }} handlers
 */
export function createChatApi({ presence, admin }) {
  return { isActiveRecently: (/** @type {string} */ userId) => presence.isOnline(userId), admin };
}
