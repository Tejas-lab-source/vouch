// @ts-check
import { PARTITIONS } from '../../application/retention.js';

/**
 * Postgres stores of matching (role `vouch_matching`), bound to one transaction.
 * @param {import('postgres').TransactionSql} tx
 * @returns {import('../../ports.js').MatchingStores}
 */
export function createMatchingStores(tx) {
  const MATCH = tx`id, user_low, user_high, created_at, unmatched_at, anonymised_at`;
  /** @param {any[]} rows */
  const first = (rows) => rows[0] ?? null;

  return {
    swipes: {
      // A like from Search may change an earlier pass into a like (ADR 0093: "passed targets can
      // be liked"); every other source keeps the first answer.
      insertLike: async (swiperId, targetId, at, source = 'deck') =>
        (source === 'search'
          ? await tx`INSERT INTO matching.swipes (swiper_id, target_id, direction, created_at, source)
              VALUES (${swiperId}, ${targetId}, 1, ${at}, ${source})
              ON CONFLICT (swiper_id, target_id)
              DO UPDATE SET direction = 1, created_at = EXCLUDED.created_at, source = 'search'
              WHERE matching.swipes.direction = 0`
          : await tx`INSERT INTO matching.swipes (swiper_id, target_id, direction, created_at, source)
              VALUES (${swiperId}, ${targetId}, 1, ${at}, ${source}) ON CONFLICT DO NOTHING`
        ).count === 1,
      // Phase 33 (Stage 5): what the like pointed at; set once, on the like row only.
      setLikedItem: async (swiperId, targetId, item) => {
        await tx`UPDATE matching.swipes SET liked_item = ${item}
          WHERE swiper_id = ${swiperId} AND target_id = ${targetId}
            AND direction = 1 AND liked_item IS NULL`;
      },
      // Phase 33 (Stage 5): what each of `others` liked of `me` (shown after a match only).
      likedItemsOf: async (others, me) =>
        others.length === 0
          ? []
          : /** @type {any} */ (
              await tx`SELECT swiper_id, liked_item FROM matching.swipes
                WHERE target_id = ${me} AND swiper_id = ANY(${others}::uuid[])
                  AND direction = 1 AND liked_item IS NOT NULL`
            ),
      // Phase 33 (Stage 5, swipe.undo.v1): removes a written pass (never a like).
      deletePass: async (swiperId, targetId, notBefore) =>
        (
          await tx`DELETE FROM matching.swipes
            WHERE swiper_id = ${swiperId} AND target_id = ${targetId}
              AND direction = 0 AND created_at >= ${notBefore}`
        ).count,
      // One round trip under the pair lock: the like back, and whether the pair ever unmatched.
      pairState: async (me, targetId, userLow, userHigh) => {
        const [row] = await tx`SELECT
            EXISTS (SELECT 1 FROM matching.swipes
              WHERE swiper_id = ${targetId} AND target_id = ${me} AND direction = 1) AS reverse_like,
            EXISTS (SELECT 1 FROM matching.matches
              WHERE user_low = ${userLow} AND user_high = ${userHigh}
                AND unmatched_at IS NOT NULL) AS previously_unmatched`;
        return {
          reverseLike: Boolean(row?.reverseLike),
          previouslyUnmatched: Boolean(row?.previouslyUnmatched),
        };
      },
      // One statement per batch. Passes by or for accounts that are no longer active are
      // dropped (a deleted user's buffered passes must not come back).
      insertPasses: async (passes) =>
        /** @type {any} */ (
          await tx`INSERT INTO matching.swipes (swiper_id, target_id, direction, created_at)
            SELECT p.swiper, p.target, 0, p.at
            FROM unnest(${passes.map((p) => p.swiperId)}::uuid[],
                        ${passes.map((p) => p.targetId)}::uuid[],
                        ${passes.map((p) => p.swipedAt)}::timestamptz[]) AS p(swiper, target, at)
            JOIN identity.active_users_v a ON a.id = p.swiper
            JOIN identity.active_users_v b ON b.id = p.target
            WHERE p.swiper <> p.target
            ON CONFLICT DO NOTHING
            RETURNING swiper_id, target_id, created_at`
        ),
      likesInCount: async (userId) =>
        Number(
          (
            await tx`SELECT count(*)::int AS n FROM matching.swipes l
              WHERE l.target_id = ${userId} AND l.direction = 1 AND l.source = 'deck'
                AND NOT EXISTS (SELECT 1 FROM matching.swipes s
                  WHERE s.swiper_id = ${userId} AND s.target_id = l.swiper_id)
                AND NOT EXISTS (SELECT 1 FROM safety.block_pairs_v b
                  WHERE b.user_id = ${userId} AND b.other_id = l.swiper_id)`
          )[0]?.n ?? 0,
        ),
      pendingLikesBatch: async (afterId, limit) =>
        /** @type {any} */ (
          await tx`SELECT l.target_id AS user_id, count(*)::int AS likes FROM matching.swipes l
            WHERE l.direction = 1 AND l.source = 'deck'
              AND (${afterId}::uuid IS NULL OR l.target_id > ${afterId}::uuid)
              AND NOT EXISTS (SELECT 1 FROM matching.swipes s
                WHERE s.swiper_id = l.target_id AND s.target_id = l.swiper_id)
              AND NOT EXISTS (SELECT 1 FROM safety.block_pairs_v b
                WHERE b.user_id = l.target_id AND b.other_id = l.swiper_id)
            GROUP BY l.target_id ORDER BY l.target_id LIMIT ${limit}`
        ),
      forUser: async (userId) =>
        /** @type {any} */ (
          await tx`SELECT target_id, direction, created_at, liked_item FROM matching.swipes
            WHERE swiper_id = ${userId} ORDER BY created_at`
        ),
      removeForUser: async (userId) =>
        (await tx`DELETE FROM matching.swipes WHERE swiper_id = ${userId} OR target_id = ${userId}`)
          .count,
      // Phase 29 (ADR 0136, D7a): Radar passes have their own, longer cutoff. Without one (a job
      // queued before this change) they are kept.
      purgePasses: async (partition, olderThan, limit, radarOlderThan = null) => {
        if (!Number.isInteger(partition) || partition < 0 || partition >= PARTITIONS) {
          throw new Error(`invalid swipes partition ${partition}`);
        }
        const table = tx(`swipes_p${partition}`);
        return (
          await tx`DELETE FROM matching.${table} WHERE ctid IN (
              SELECT ctid FROM matching.${table}
              WHERE direction = 0 AND created_at < ${olderThan}
                AND (source <> 'radar'
                  OR (${radarOlderThan}::timestamptz IS NOT NULL
                    AND created_at < ${radarOlderThan}::timestamptz))
              LIMIT ${limit})`
        ).count;
      },
      // Phase 29 (ADR 0136): a Radar pass is written at once (not buffered), so the person does
      // not come back in the next search. The first answer for a pair wins.
      insertRadarPass: async (swiperId, targetId, at) =>
        (
          await tx`INSERT INTO matching.swipes (swiper_id, target_id, direction, created_at, source)
            VALUES (${swiperId}, ${targetId}, 0, ${at}, 'radar') ON CONFLICT DO NOTHING`
        ).count === 1,
      // Radar likes the user has not answered, newest first, from active accounts and not blocked
      // either way. Further eligibility is applied by the caller.
      radarLikesIn: async (userId, before, limit) =>
        /** @type {any} */ (
          await tx`SELECT l.swiper_id, l.created_at FROM matching.swipes l
            JOIN identity.active_users_v a ON a.id = l.swiper_id
            WHERE l.target_id = ${userId} AND l.direction = 1 AND l.source = 'radar'
              AND (${before?.at ?? null}::timestamptz IS NULL
                OR (l.created_at, l.swiper_id) < (${before?.at ?? null}::timestamptz, ${before?.id ?? null}::uuid))
              AND NOT EXISTS (SELECT 1 FROM matching.swipes s
                WHERE s.swiper_id = ${userId} AND s.target_id = l.swiper_id)
              AND NOT EXISTS (SELECT 1 FROM safety.block_pairs_v b
                WHERE b.user_id = ${userId} AND b.other_id = l.swiper_id)
            ORDER BY l.created_at DESC, l.swiper_id DESC LIMIT ${limit}`
        ),
      hasPendingRadarLike: async (likerId, userId) =>
        (
          await tx`SELECT 1 FROM matching.swipes l
            WHERE l.swiper_id = ${likerId} AND l.target_id = ${userId}
              AND l.direction = 1 AND l.source = 'radar'
              AND NOT EXISTS (SELECT 1 FROM matching.swipes s
                WHERE s.swiper_id = ${userId} AND s.target_id = ${likerId})`
        ).length > 0,
    },
    matches: {
      createOrGet: async ({ id, userLow, userHigh, at }) => {
        const inserted = first(
          await tx`INSERT INTO matching.matches (id, user_low, user_high, created_at)
            VALUES (${id}, ${userLow}, ${userHigh}, ${at})
            ON CONFLICT (user_low, user_high) DO NOTHING RETURNING ${MATCH}`,
        );
        if (inserted) return { match: inserted, created: true };
        return {
          match: first(
            await tx`SELECT ${MATCH} FROM matching.matches
              WHERE user_low = ${userLow} AND user_high = ${userHigh}`,
          ),
          created: false,
        };
      },
      findPair: async (userLow, userHigh) =>
        first(
          await tx`SELECT ${MATCH} FROM matching.matches
            WHERE user_low = ${userLow} AND user_high = ${userHigh}`,
        ),
      find: async (id) => first(await tx`SELECT ${MATCH} FROM matching.matches WHERE id = ${id}`),
      findForUpdate: async (id) =>
        first(await tx`SELECT ${MATCH} FROM matching.matches WHERE id = ${id} FOR UPDATE`),
      setUnmatched: async (id, at) => {
        await tx`UPDATE matching.matches SET unmatched_at = ${at}
          WHERE id = ${id} AND unmatched_at IS NULL`;
      },
      activeForUser: async (userId, after, limit) =>
        /** @type {any} */ (
          await tx`SELECT ${MATCH} FROM matching.matches
            WHERE (user_low = ${userId} OR user_high = ${userId})
              AND unmatched_at IS NULL AND anonymised_at IS NULL
              ${after ? tx`AND (created_at, id) < (${after.createdAt}, ${after.id})` : tx``}
            ORDER BY created_at DESC, id DESC
            LIMIT ${limit}`
        ),
      allForUser: async (userId) =>
        /** @type {any} */ (
          await tx`SELECT ${MATCH} FROM matching.matches
            WHERE user_low = ${userId} OR user_high = ${userId} ORDER BY created_at`
        ),
      anonymise: async (id, userLow, userHigh, at) => {
        await tx`UPDATE matching.matches
          SET user_low = ${userLow}, user_high = ${userHigh},
              anonymised_at = coalesce(anonymised_at, ${at})
          WHERE id = ${id}`;
      },
    },
  };
}
