// @ts-check
import { matchCreated, radarLikeReceived, ServiceError, swipeRecorded } from '@vouch/contracts';
import { canonicalPair, decideMatch } from '../domain/pair.js';

/** What every swipe that does not create or find a match returns, including blocked pairs. */
const NO_MATCH = Object.freeze({ matched: false, matchId: null });

/** Thrown inside the like transaction to roll it back when the pair turns out to be blocked. */
class BlockedPair extends Error {}

/**
 * `POST /v1/swipes` (ADR 0016). Idempotent on `swipeId` (the stored result is replayed) and on
 * the pair (the first swipe wins). A blocked pair is never revealed: the answer is the same as
 * a pass and nothing is stored.
 * @param {import('../ports.js').MatchingDeps} deps
 */
export function makeSwipe(deps) {
  const { useCase, uow, read, passes, queue, lockPair, identity, profiles, discovery, safety } =
    deps;
  const { clock, newId, observeLockHold } = deps;

  /**
   * One transaction: insert the like, take the pair lock, re-check the block on the same
   * transaction, look for the like back, and create the match at most once.
   * @param {string} me
   * @param {string} targetId
   * @param {'deck' | 'radar' | 'search'} [source]  Phase 18: a Radar wave is a like that stays silent; Phase 21: a like from Search.
   * @param {{ announce?: boolean }} [options]  Phase 29 (ADR 0136): announce a new Radar like that made no match (`radar.like_received.v1`, one generic push). Waves never do.
   */
  async function like(me, targetId, source = 'deck', { announce = false } = {}) {
    const at = clock.now();
    /** @type {number | null} */
    let lockedAt = null;
    try {
      const result = await uow.run(async ({ tx, stores, emit }) => {
        const fresh = await stores.swipes.insertLike(me, targetId, at, source);
        // Phase 16 (ADR 0054): the like is an interaction, once (a repeat finds the row).
        if (fresh) {
          await emit(swipeRecorded, {
            swiperId: me,
            targetId,
            direction: 'like',
            swipedAt: at.toISOString(),
            ...(source === 'radar' || source === 'search' ? { source } : {}),
          });
        }
        await lockPair(tx, me, targetId);
        lockedAt = performance.now();
        const [low, high] = canonicalPair(me, targetId);
        // Both checks run under the lock, concurrently (Redis and Postgres), so the lock is
        // held for one round trip fewer (Phase 14).
        const [blocked, state] = await Promise.all([
          safety.blockPolicy.isBlocked(me, targetId, { tx }),
          stores.swipes.pairState(me, targetId, low, high),
        ]);
        const decision = decideMatch({ blocked, ...state });
        if (decision === 'blocked') throw new BlockedPair();
        if (decision === 'none') {
          if (fresh && announce) {
            await emit(radarLikeReceived, {
              likerId: me,
              targetId,
              likedAt: at.toISOString(),
            });
          }
          return NO_MATCH;
        }
        const { match, created } = await stores.matches.createOrGet({
          id: newId(),
          userLow: low,
          userHigh: high,
          at,
        });
        if (created) {
          await emit(matchCreated, {
            matchId: match.id,
            userLow: low,
            userHigh: high,
            firstLikerId: targetId,
            createdAt: at.toISOString(),
            ...(source === 'radar' || source === 'search' ? { source } : {}),
          });
        }
        return { matched: true, matchId: match.id };
      });
      return result;
    } catch (error) {
      if (error instanceof BlockedPair) return NO_MATCH;
      throw error;
    } finally {
      if (lockedAt !== null) observeLockHold(performance.now() - lockedAt);
    }
  }

  /**
   * Buffers a pass (written in batches by `matching.flushPasses`).
   * @param {string} me
   * @param {string} targetId
   */
  async function pass(me, targetId) {
    const length = await passes.push({
      swiperId: me,
      targetId,
      swipedAt: clock.now().toISOString(),
    });
    if (length >= 500) await queue.enqueueFlush();
    return NO_MATCH;
  }

  const swipe = useCase(
    'matching.swipe',
    /** @param {{ swipeId: string, targetId: string, direction: 'like' | 'pass' }} input */
    async (input, ctx) => {
      const me = /** @type {string} */ (ctx.actor?.userId);
      const [target] = await identity.getUsersByPublicIds([input.targetId]);
      if (!target || target.status === 'deleted') throw new ServiceError('NOT_FOUND');
      if (target.id === me) {
        throw new ServiceError('VALIDATION_FAILED', { message: 'You cannot swipe yourself.' });
      }
      if (!(await profiles.isActive(me))) throw new ServiceError('PROFILE_INCOMPLETE');
      // Checked before anything that could differ for a blocked pair, so the answer reveals
      // nothing.
      if (await safety.blockPolicy.isBlocked(me, target.id)) return NO_MATCH;
      const [low, high] = canonicalPair(me, target.id);
      const existing = await read((stores) => stores.matches.findPair(low, high));
      if (existing && !existing.unmatchedAt && !existing.anonymisedAt) {
        return { matched: true, matchId: existing.id };
      }
      if (!(await discovery.wasServed(me, target.id))) throw new ServiceError('NOT_SERVED');
      return input.direction === 'like' ? like(me, target.id) : pass(me, target.id);
    },
    { idempotent: true },
  );

  /**
   * Phase 18 (ADR 0066): a Radar wave. The radar module has already checked that the person is in
   * the waver's nearby result (which includes the read check), so this does not need the deck's
   * "was served" rule. Everything else is the deck's like: the same pair lock, the same block
   * check, one match per pair. Returns nothing: the caller must not learn whether it matched.
   * @param {{ swiperId: string, targetId: string }} input
   */
  async function waveLike({ swiperId, targetId }) {
    const [low, high] = canonicalPair(swiperId, targetId);
    const existing = await read((stores) => stores.matches.findPair(low, high));
    if (existing) return;
    await like(swiperId, targetId, 'radar');
  }

  /**
   * Phase 21 (ADR 0093): a like from Search. The search module has already checked eligibility,
   * that the person was in the searcher's results and the like limits. Same pair lock, block
   * check and one match per pair as the deck. Returns nothing: the caller must not learn whether
   * it matched.
   * @param {{ swiperId: string, targetId: string }} input
   */
  async function searchLike({ swiperId, targetId }) {
    const [low, high] = canonicalPair(swiperId, targetId);
    const existing = await read((stores) => stores.matches.findPair(low, high));
    if (existing && !existing.unmatchedAt && !existing.anonymisedAt) return;
    await like(swiperId, targetId, 'search');
  }

  /**
   * Phase 29 (ADR 0136): Like or Pass from Radar. The radar module has already checked that the
   * person was in the swiper's latest search, or liked the swiper on Radar and is unanswered.
   * A like is the deck's like (pair lock, block check, one match); a pass is written at once
   * with `source = 'radar'` and kept 180 days. A blocked pair gets the plain no-match answer.
   * @param {{ swiperId: string, targetId: string, direction: 'like' | 'pass' }} input
   * @returns {Promise<{ matched: boolean, matchId: string | null }>}
   */
  async function radarSwipe({ swiperId, targetId, direction }) {
    if (await safety.blockPolicy.isBlocked(swiperId, targetId)) return NO_MATCH;
    const [low, high] = canonicalPair(swiperId, targetId);
    const existing = await read((stores) => stores.matches.findPair(low, high));
    if (existing && !existing.unmatchedAt && !existing.anonymisedAt) {
      return { matched: true, matchId: existing.id };
    }
    if (existing) return NO_MATCH;
    if (direction === 'like') return like(swiperId, targetId, 'radar', { announce: true });
    const at = clock.now();
    await uow.run(async ({ stores, emit }) => {
      if (await stores.swipes.insertRadarPass(swiperId, targetId, at)) {
        await emit(swipeRecorded, {
          swiperId,
          targetId,
          direction: 'pass',
          swipedAt: at.toISOString(),
          source: 'radar',
        });
      }
    });
    return NO_MATCH;
  }

  /**
   * Phase 29 (ADR 0136): one page of unanswered Radar likes for the user, newest first.
   * @param {string} userId @param {{ at: Date, id: string } | null} before @param {number} limit
   */
  const radarLikesIn = (userId, before, limit) =>
    read((stores) => stores.swipes.radarLikesIn(userId, before, limit));
  /** @param {string} likerId @param {string} userId */
  const hasPendingRadarLike = (likerId, userId) =>
    read((stores) => stores.swipes.hasPendingRadarLike(likerId, userId));

  return { swipe, like, waveLike, searchLike, radarSwipe, radarLikesIn, hasPendingRadarLike };
}
