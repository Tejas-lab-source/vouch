// @ts-check

/**
 * What a poster is told about their own post (ADR 0075). One generic screen where the reason
 * could be abused to probe the filters; a specific, kind screen for self-harm and sexual
 * violence; the rule (never the word) for identity blocks. Scores, thresholds and exact blocked
 * words appear nowhere.
 *
 * @typedef {{ kind: 'none' | 'checking' | 'under_review' | 'identity' | 'community_rules' | 'support_self_harm' | 'support_sexual_violence', rule: 'name' | 'phone' | 'email' | 'handle' | 'link' | 'roll' | 'room' | null }} Notice
 * @typedef {{ status: string, category: string | null, detail: string | null, hidden: boolean, expiresAt: Date | null }} PostFacts
 */

const RULES = new Set(['name', 'phone', 'email', 'handle', 'link', 'roll', 'room']);

/** @param {PostFacts} post @returns {Notice} */
export function noticeOf(post) {
  if (post.status === 'pending') return { kind: 'checking', rule: null };
  if (post.category === 'self_harm') return { kind: 'support_self_harm', rule: null };
  if (post.category === 'sexual_violence') return { kind: 'support_sexual_violence', rule: null };
  if (post.status === 'blocked' || post.status === 'removed') {
    if (post.category === 'identity') {
      const rule = post.detail && RULES.has(post.detail) ? post.detail : 'name';
      return { kind: 'identity', rule: /** @type {any} */ (rule) };
    }
    return { kind: 'community_rules', rule: null };
  }
  if (post.status === 'held' || (post.status === 'live' && post.hidden)) {
    return { kind: 'under_review', rule: null };
  }
  return { kind: 'none', rule: null };
}

/**
 * The state a poster sees: live, under review, not published, expired, or still checking.
 * @param {PostFacts} post @param {Date} now
 * @returns {'checking' | 'live' | 'under_review' | 'not_published' | 'expired'}
 */
export function authorStatusOf(post, now) {
  if (post.status === 'pending') return 'checking';
  if (post.status === 'expired') return 'expired';
  if (post.status === 'live') {
    if (post.expiresAt && post.expiresAt <= now) return 'expired';
    return post.hidden ? 'under_review' : 'live';
  }
  if (post.status === 'held') return 'under_review';
  return 'not_published';
}
