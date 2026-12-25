// @ts-check

/**
 * Public in-process API of matching. Other modules call only this.
 * - `areMatched(a, b)`: whether the two users have an active match.
 * - `getMatch(matchId)`: `{ id, userLow, userHigh, createdAt, unmatchedAt, anonymisedAt }` or null.
 * - `waveLike({ swiperId, targetId })`: Phase 18, a Radar wave (a silent like; a mutual one matches).
 * - `searchLike({ swiperId, targetId })`: Phase 21, a like from Search (silent; a mutual one matches).
 * - `radarSwipe({ swiperId, targetId, direction })`: Phase 29, Like/Pass from Radar (the caller
 *   checks the target was in the latest search or liked the swiper); `{ matched, matchId }`.
 * - `radarLikesIn(userId, before, limit)`: Phase 29, unanswered Radar likes, newest first.
 * - `hasPendingRadarLike(likerId, userId)`: Phase 29, whether that Radar like is unanswered.
 * - `likesIn(userId)`: how many people liked the user and are still unanswered (a count only).
 * @param {ReturnType<typeof import('./adapters/wiring.js').buildMatchingHandlers>} handlers
 */
export function createMatchingApi({
  areMatched,
  getMatch,
  likesIn,
  pendingLikes,
  waveLike,
  searchLike,
  radarSwipe,
  radarLikesIn,
  hasPendingRadarLike,
}) {
  return {
    areMatched,
    getMatch,
    likesIn,
    pendingLikes,
    waveLike,
    searchLike,
    radarSwipe,
    radarLikesIn,
    hasPendingRadarLike,
  };
}
