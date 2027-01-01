// @ts-check

/**
 * Phase 33 (Stage 4, `nav.simple.v1`): Discover, Chats and Profile. Matches moves into Chats (new
 * matches at the top, "See all" opens the Matches page, whose route keeps working). Every other
 * feature tab (Feed, Radar, Gossip, Events, Search) is still shown or hidden only by its own flag
 * (owner rule: features are hidden by their existing flags), so with those flags off the bar has
 * exactly three tabs. Mobile names Discover `index`.
 */
export const SIMPLE_TAB_IDS = Object.freeze(['discover', 'index', 'chats', 'profile']);
/** Tabs that `nav.simple.v1` folds into another tab. */
export const MERGED_TABS = Object.freeze(['matches']);

/**
 * The tabs to show in the bar.
 * @template {{ id: string }} T
 * @param {readonly T[]} tabs  From the `home.tabs` slot (already filtered by their own flags).
 * @param {boolean} simple  `nav.simple.v1`.
 * @returns {T[]}
 */
export function visibleTabs(tabs, simple) {
  return simple ? tabs.filter((tab) => !MERGED_TABS.includes(tab.id)) : [...tabs];
}

/**
 * New matches: no message yet in either direction (Phase 13 rule), newest first, at most `max`.
 * @template {{ matchId: string, conversationId: string | null }} M
 * @param {readonly M[]} matches
 * @param {readonly { conversationId: string, lastMessage?: unknown }[]} conversations
 * @param {number} [max]
 * @returns {M[]}
 */
export function freshMatches(matches, conversations, max = 10) {
  const talked = new Set(conversations.filter((c) => c.lastMessage).map((c) => c.conversationId));
  return matches.filter((m) => !talked.has(m.conversationId ?? m.matchId)).slice(0, max);
}
