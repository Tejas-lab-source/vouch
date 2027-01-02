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
    // Phase 34 (Free now): hours and waves. Expiry is always checked here, when read.
    free: {
      session: async (userId, now) =>
        first(
          await tx`SELECT user_id, session_id, campus_id, activity, audience, started_at, ends_at
            FROM matching.free_sessions
            WHERE user_id = ${userId} AND ended_at IS NULL AND ends_at > ${now}`,
        ),
      // A new hour replaces an ended one; a running hour is kept (returned unchanged).
      start: async (row) =>
        first(
          await tx`INSERT INTO matching.free_sessions
              (user_id, session_id, campus_id, activity, audience, started_at, ends_at)
            VALUES (${row.userId}, ${row.sessionId}, ${row.campusId}, ${row.activity},
              ${row.audience}, ${row.startedAt}, ${row.endsAt})
            ON CONFLICT (user_id) DO UPDATE SET session_id = EXCLUDED.session_id,
              campus_id = EXCLUDED.campus_id, activity = EXCLUDED.activity,
              audience = EXCLUDED.audience, started_at = EXCLUDED.started_at,
              ends_at = EXCLUDED.ends_at, ended_at = NULL
            WHERE matching.free_sessions.ended_at IS NOT NULL
              OR matching.free_sessions.ends_at <= EXCLUDED.started_at
            RETURNING user_id, session_id, campus_id, activity, audience, started_at, ends_at`,
        ),
      // "I'm done", a ban or a deletion: the hour ends now and the person's own waves with it.
      end: async (userId, at) => {
        await tx`UPDATE matching.free_sessions SET ended_at = ${at}
          WHERE user_id = ${userId} AND ended_at IS NULL`;
        await tx`UPDATE matching.free_waves SET expires_at = ${at}
          WHERE sender_id = ${userId} AND expires_at > ${at}`;
      },
      // Everyone free now on a campus, except the viewer (at most `limit`, soonest-ending last).
      freeOn: async (campusId, viewerId, now, limit) =>
        /** @type {any} */ (
          await tx`SELECT user_id, session_id, activity, audience, ends_at
            FROM matching.free_sessions
            WHERE campus_id = ${campusId} AND ended_at IS NULL AND ends_at > ${now}
              AND user_id <> ${viewerId}
            ORDER BY started_at DESC LIMIT ${limit}`
        ),
      sessionsOf: async (ids, now) =>
        ids.length === 0
          ? []
          : /** @type {any} */ (
              await tx`SELECT user_id, session_id, campus_id, activity, audience, ends_at
                FROM matching.free_sessions
                WHERE user_id = ANY(${ids}::uuid[]) AND ended_at IS NULL AND ends_at > ${now}`
            ),
      // Active matches between `userId` and any of `ids`: other person → match id.
      matchedAmong: async (userId, ids) =>
        ids.length === 0
          ? new Map()
          : new Map(
              /** @type {any[]} */ (
                await tx`SELECT id, CASE WHEN user_low = ${userId} THEN user_high ELSE user_low END AS other
                  FROM matching.matches
                  WHERE unmatched_at IS NULL AND anonymised_at IS NULL
                    AND ((user_low = ${userId} AND user_high = ANY(${ids}::uuid[]))
                      OR (user_high = ${userId} AND user_low = ANY(${ids}::uuid[])))`
              ).map((r) => [/** @type {string} */ (r.other), /** @type {string} */ (r.id)]),
            ),
      // The wave, once per sender hour and target. True only when it is new.
      insertWave: async (w) =>
        (
          await tx`INSERT INTO matching.free_waves
              (id, sender_id, target_id, sender_session_id, activity, created_at, expires_at)
            VALUES (${w.id}, ${w.senderId}, ${w.targetId}, ${w.sessionId}, ${w.activity},
              ${w.at}, ${w.expiresAt})
            ON CONFLICT (sender_session_id, target_id) DO NOTHING`
        ).count === 1,
      // Whom the sender waved at in this hour (for "Waved").
      wavedIn: async (sessionId) =>
        new Set(
          /** @type {any[]} */ (
            await tx`SELECT target_id FROM matching.free_waves
              WHERE sender_session_id = ${sessionId}`
          ).map((r) => /** @type {string} */ (r.targetId)),
        ),
      // Live waves to the target, minus the ones they said "Not now" to in this hour of theirs.
      wavesTo: async (targetId, targetSessionId, now) =>
        /** @type {any} */ (
          await tx`SELECT id, sender_id, sender_session_id, activity, expires_at, match_id
            FROM matching.free_waves
            WHERE target_id = ${targetId} AND expires_at > ${now} AND match_id IS NULL
              AND dismissed_session_id IS DISTINCT FROM ${targetSessionId}
            ORDER BY created_at DESC LIMIT 50`
        ),
      // A live wave from `senderId` to `targetId` (for a wave that meets one coming back).
      liveWave: async (senderId, targetId, now) =>
        first(
          await tx`SELECT id, sender_id, target_id, sender_session_id, activity, expires_at,
              match_id
            FROM matching.free_waves
            WHERE sender_id = ${senderId} AND target_id = ${targetId} AND expires_at > ${now}
            ORDER BY created_at DESC LIMIT 1`,
        ),
      waveForUpdate: async (id) =>
        first(
          await tx`SELECT id, sender_id, target_id, sender_session_id, activity, expires_at,
              dismissed_session_id, match_id
            FROM matching.free_waves WHERE id = ${id} FOR UPDATE`,
        ),
      dismiss: async (id, targetId, targetSessionId) => {
        await tx`UPDATE matching.free_waves SET dismissed_session_id = ${targetSessionId}
          WHERE id = ${id} AND target_id = ${targetId}`;
      },
      // Both directions of the pair, once they matched.
      setMatched: async (a, b, matchId) => {
        await tx`UPDATE matching.free_waves SET match_id = ${matchId}
          WHERE match_id IS NULL
            AND ((sender_id = ${a} AND target_id = ${b}) OR (sender_id = ${b} AND target_id = ${a}))`;
      },
      activityOfMatch: async (matchId, userId) =>
        /** @type {string | null} */ (
          first(
            await tx`SELECT activity FROM matching.free_waves
              WHERE match_id = ${matchId} AND (sender_id = ${userId} OR target_id = ${userId})
              ORDER BY created_at LIMIT 1`,
          )?.activity ?? null
        ),
      removeBetween: async (a, b) => {
        await tx`DELETE FROM matching.free_waves
          WHERE (sender_id = ${a} AND target_id = ${b}) OR (sender_id = ${b} AND target_id = ${a})`;
      },
      removeForUser: async (userId) => {
        await tx`DELETE FROM matching.free_waves
          WHERE sender_id = ${userId} OR target_id = ${userId}`;
        await tx`DELETE FROM matching.free_sessions WHERE user_id = ${userId}`;
      },
      // Nightly: ended or expired hours and waves (kept no longer than about a day).
      purge: async (before) => {
        const waves = await tx`DELETE FROM matching.free_waves WHERE expires_at <= ${before}`;
        const sessions = await tx`DELETE FROM matching.free_sessions
          WHERE coalesce(ended_at, ends_at) <= ${before}`;
        return waves.count + sessions.count;
      },
    },
  };
}
