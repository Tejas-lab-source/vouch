// @ts-check

/** @param {any} rows @returns {any[]} */
const rowsOf = (rows) => /** @type {any[]} */ (rows);

/**
 * Search's tables and the published views it reads (Phase 21). The candidate query reads only the
 * MASKED view `profiles.search_people_v`: a hidden field is NULL there, so it cannot match.
 * @param {import('postgres').TransactionSql} tx
 */
export function createSearchStores(tx) {
  return {
    settings: {
      /** @param {string} userId */
      find: async (userId) => {
        const [row] = rowsOf(
          await tx`SELECT discoverability, chosen_at, prompt_snoozed_until
            FROM search.settings WHERE user_id = ${userId}`,
        );
        return row ?? null;
      },
      /** @param {string} userId @param {string} value @param {Date} at */
      choose: async (userId, value, at) => {
        await tx`INSERT INTO search.settings (user_id, discoverability, chosen_at, updated_at)
          VALUES (${userId}, ${value}, ${at}, ${at})
          ON CONFLICT (user_id) DO UPDATE
            SET discoverability = EXCLUDED.discoverability, chosen_at = EXCLUDED.chosen_at,
              updated_at = EXCLUDED.updated_at`;
      },
      /** @param {string} userId @param {Date} until @param {Date} at */
      snooze: async (userId, until, at) => {
        await tx`INSERT INTO search.settings (user_id, prompt_snoozed_until, updated_at)
          VALUES (${userId}, ${until}, ${at})
          ON CONFLICT (user_id) DO UPDATE
            SET prompt_snoozed_until = EXCLUDED.prompt_snoozed_until,
              updated_at = EXCLUDED.updated_at`;
      },
      /** @param {string} userId */
      erase: async (userId) => {
        await tx`DELETE FROM search.settings WHERE user_id = ${userId}`;
      },
      /** People by choice, for the gauge. */
      counts: async () =>
        rowsOf(
          await tx`SELECT COALESCE(discoverability, 'unchosen') AS mode, count(*)::int AS n
            FROM search.settings GROUP BY 1`,
        ),
    },

    /** The searcher's own college and cluster; absent when the profile is not active. */
    viewer: async (/** @type {string} */ userId) => {
      const [row] = rowsOf(
        await tx`SELECT user_id, college_id, cluster_id FROM profiles.search_people_v
          WHERE user_id = ${userId}`,
      );
      return row ?? null;
    },

    /**
     * The people who may match a query, before eligibility. Discoverability, the college rule and
     * the discovery cluster are applied here; a name is required to match when there is one, and
     * otherwise every given filter is. Each row says which filters it matched (the score).
     * @param {{ viewerId: string, collegeId: string, clusterId: string, cross: boolean, today: string, seed: string, limit: number, q: import('../../domain/query.js').SearchQuery }} p
     */
    candidates: async ({ viewerId, collegeId, clusterId, cross, today, seed, limit, q }) => {
      const hasName = q.nameKey !== null;
      const name = q.nameKey ?? '';
      const nameLen = name.length;
      return rowsOf(
        await tx`
          SELECT * FROM (
            SELECT s.user_id, u.public_id, u.grad_year, s.is_public, d.discoverability, s.college_id,
              (${hasName}::boolean AND (
                s.name_norm LIKE ${name} || '%'
                OR (${nameLen}::int >= 4
                  AND levenshtein(left(s.name_norm, ${nameLen}::int), ${name}) <=
                    CASE WHEN ${nameLen}::int >= 6 THEN 2 ELSE 1 END)
                OR similarity(s.name_norm, ${name}) >= 0.45)) AS m_name,
              (${q.collegeId}::uuid IS NOT NULL AND s.college_id = ${q.collegeId}::uuid) AS m_college,
              (${q.gradYear}::int IS NOT NULL AND s.is_public AND u.grad_year = ${q.gradYear}::int) AS m_year,
              (${q.course}::int IS NOT NULL AND s.course = ${q.course}::int) AS m_course,
              ((${q.ageMin}::int IS NOT NULL OR ${q.ageMax}::int IS NOT NULL)
                AND date_part('year', age(${today}::date, s.birth_date))::int
                  BETWEEN COALESCE(${q.ageMin}::int, 0) AND COALESCE(${q.ageMax}::int, 200)) AS m_age,
              (${q.interests.length}::int > 0 AND s.interests && ${q.interests}::smallint[]) AS m_interests,
              (${q.homeState}::text IS NOT NULL AND s.home_state = ${q.homeState}::text) AS m_home
            FROM search.settings d
            JOIN profiles.search_people_v s ON s.user_id = d.user_id
            JOIN identity.search_users_v u ON u.id = s.user_id
            -- Phase 30 (ADR 0141): only verified students are found (never a claimed college).
            JOIN identity.student_status_v st ON st.id = s.user_id AND st.student_verified
            WHERE d.discoverability IN ('my_college', 'all_colleges')
              AND s.user_id <> ${viewerId}
              AND s.cluster_id = ${clusterId}
              AND (s.college_id = ${collegeId}
                OR (d.discoverability = 'all_colleges' AND ${cross}::boolean))
          ) t
          WHERE CASE WHEN ${hasName}::boolean THEN t.m_name ELSE
            (${q.collegeId}::uuid IS NULL OR t.m_college)
            AND (${q.gradYear}::int IS NULL OR t.m_year)
            AND (${q.course}::int IS NULL OR t.m_course)
            AND (${q.ageMin}::int IS NULL AND ${q.ageMax}::int IS NULL OR t.m_age)
            AND (${q.interests.length}::int = 0 OR t.m_interests)
            AND (${q.homeState}::text IS NULL OR t.m_home) END
          ORDER BY (t.m_name::int + t.m_college::int + t.m_year::int + t.m_course::int
              + t.m_age::int + t.m_interests::int + t.m_home::int) DESC,
            md5(t.user_id::text || ${seed})
          LIMIT ${limit}`,
      );
    },

    /**
     * How the searcher stands with each candidate, from the published views only.
     * @param {string} viewerId @param {readonly string[]} ids
     */
    relations: async (viewerId, ids) => {
      const list = [...ids];
      if (list.length === 0) {
        return {
          matches: new Map(),
          liked: new Set(),
          swiped: new Set(),
          passedMe: new Set(),
          blocked: new Set(),
        };
      }
      const [matches, liked, swiped, theySaw, likedMe, blocked] = await Promise.all([
        tx`SELECT id, CASE WHEN user_low = ${viewerId} THEN user_high ELSE user_low END AS other
          FROM matching.active_matches_v
          WHERE (user_low = ${viewerId} AND user_high = ANY(${list}::uuid[]))
            OR (user_high = ${viewerId} AND user_low = ANY(${list}::uuid[]))`,
        tx`SELECT user_id FROM matching.likes_in_v
          WHERE swiper_id = ${viewerId} AND user_id = ANY(${list}::uuid[])`,
        tx`SELECT target_id FROM matching.seen_v
          WHERE swiper_id = ${viewerId} AND target_id = ANY(${list}::uuid[])`,
        tx`SELECT swiper_id FROM matching.seen_v
          WHERE target_id = ${viewerId} AND swiper_id = ANY(${list}::uuid[])`,
        tx`SELECT swiper_id FROM matching.likes_in_v
          WHERE user_id = ${viewerId} AND swiper_id = ANY(${list}::uuid[])`,
        tx`SELECT other_id FROM safety.block_pairs_v
          WHERE user_id = ${viewerId} AND other_id = ANY(${list}::uuid[])`,
      ]);
      const likedMeSet = new Set(rowsOf(likedMe).map((r) => /** @type {string} */ (r.swiperId)));
      return {
        matches: new Map(
          rowsOf(matches).map((r) => [
            /** @type {string} */ (r.other),
            /** @type {string} */ (r.id),
          ]),
        ),
        liked: new Set(rowsOf(liked).map((r) => /** @type {string} */ (r.userId))),
        swiped: new Set(rowsOf(swiped).map((r) => /** @type {string} */ (r.targetId))),
        // They acted on me and it was not a like: they passed me.
        passedMe: new Set(
          rowsOf(theySaw)
            .map((r) => /** @type {string} */ (r.swiperId))
            .filter((id) => !likedMeSet.has(id)),
        ),
        blocked: new Set(rowsOf(blocked).map((r) => /** @type {string} */ (r.otherId))),
      };
    },

    activity: {
      /** @param {{ id: string, userId: string, at: Date, shape: Buffer, filterCount: number, hasName: boolean, resolvedTo: string[] }} a */
      insert: async (a) => {
        await tx`INSERT INTO search.activity (id, user_id, at, shape, filter_count, has_name, resolved_to)
          VALUES (${a.id}, ${a.userId}, ${a.at}, ${a.shape}, ${a.filterCount}, ${a.hasName},
            ${a.resolvedTo}::uuid[])`;
      },
      /** @param {string} userId @param {string} targetId @param {Date} since */
      countWithTarget: async (userId, targetId, since) => {
        const [row] = rowsOf(
          await tx`SELECT count(*)::int AS n FROM search.activity
            WHERE user_id = ${userId} AND at >= ${since} AND ${targetId}::uuid = ANY(resolved_to)`,
        );
        return Number(row?.n ?? 0);
      },
      /** @param {string} userId @param {Date} since */
      distinctShapesSince: async (userId, since) => {
        const [row] = rowsOf(
          await tx`SELECT count(DISTINCT shape)::int AS n FROM search.activity
            WHERE user_id = ${userId} AND at >= ${since}`,
        );
        return Number(row?.n ?? 0);
      },
      /** @param {string} userId @param {Date} since @param {number} limit */
      recent: async (userId, since, limit) =>
        rowsOf(
          await tx`SELECT at, filter_count, has_name, resolved_to FROM search.activity
            WHERE user_id = ${userId} AND at >= ${since} ORDER BY at DESC LIMIT ${limit}`,
        ),
      /** @param {Date} before @param {number} limit */
      purgeBefore: async (before, limit) =>
        (
          await tx`DELETE FROM search.activity WHERE id IN (
            SELECT id FROM search.activity WHERE at < ${before} LIMIT ${limit})`
        ).count,
      /** @param {string} userId */
      erase: async (userId) => {
        await tx`DELETE FROM search.activity WHERE user_id = ${userId}`;
      },
    },

    anomalies: {
      /** @param {{ id: string, userId: string, kind: string, count: number, windowHours: number, recentAnomalies: number, at: Date }} a */
      insert: async (a) => {
        await tx`INSERT INTO search.anomalies (id, user_id, kind, count, window_hours, recent_anomalies, created_at)
          VALUES (${a.id}, ${a.userId}, ${a.kind}, ${a.count}, ${a.windowHours}, ${a.recentAnomalies}, ${a.at})`;
      },
      /** @param {string} userId @param {Date} since */
      countSince: async (userId, since) => {
        const [row] = rowsOf(
          await tx`SELECT count(*)::int AS n FROM search.anomalies
            WHERE user_id = ${userId} AND created_at >= ${since}`,
        );
        return Number(row?.n ?? 0);
      },
      /** @param {'open' | 'reviewed'} status @param {{ limit: number, cursor: { at: Date, id: string } | null }} page */
      list: async (status, { limit, cursor }) =>
        rowsOf(
          cursor
            ? await tx`SELECT * FROM search.anomalies
                WHERE status = ${status} AND (created_at, id) > (${cursor.at}, ${cursor.id})
                ORDER BY created_at, id LIMIT ${limit}`
            : await tx`SELECT * FROM search.anomalies WHERE status = ${status}
                ORDER BY created_at, id LIMIT ${limit}`,
        ),
      /** @param {string} id */
      get: async (id) => {
        const [row] = rowsOf(await tx`SELECT * FROM search.anomalies WHERE id = ${id}`);
        return row ?? null;
      },
      /** @param {string} id @param {string} staffId @param {string} note @param {Date} at */
      review: async (id, staffId, note, at) => {
        const [row] = rowsOf(
          await tx`UPDATE search.anomalies SET status = 'reviewed', reviewed_at = ${at},
            reviewed_by = ${staffId}, note = ${note} WHERE id = ${id} RETURNING *`,
        );
        return row ?? null;
      },
      openCount: async () => {
        const [row] = rowsOf(
          await tx`SELECT count(*)::int AS n FROM search.anomalies WHERE status = 'open'`,
        );
        return Number(row?.n ?? 0);
      },
      /** @param {Date} before @param {number} limit */
      purgeReviewedBefore: async (before, limit) =>
        (
          await tx`DELETE FROM search.anomalies WHERE id IN (
            SELECT id FROM search.anomalies WHERE status = 'reviewed' AND reviewed_at < ${before}
            LIMIT ${limit})`
        ).count,
      /** @param {string} userId */
      erase: async (userId) => {
        await tx`DELETE FROM search.anomalies WHERE user_id = ${userId}`;
      },
    },

    /** Colleges the filter panel may offer: the searcher's cluster; own college only unless cross. */
    colleges: async (/** @type {string} */ clusterId) =>
      rowsOf(
        await tx`SELECT id, name, short_name FROM platform.colleges_v
          WHERE cluster_id = ${clusterId} ORDER BY name, id`,
      ),

    /** A write to the personal-data access log (the audited anomaly detail). @param {any} e */
    pii: {
      log: async (/** @type {any} */ e) => {
        await tx`INSERT INTO platform.pii_access_log (subject_id, data_kind, purpose, actor_type,
            actor_id, reference, accessed_at)
          VALUES (${e.subjectId}, ${e.kind}, ${e.purpose}, ${e.actorType}, ${e.actorId ?? null},
            ${e.reference ?? null}, ${e.at})`;
      },
    },
  };
}

/** @typedef {ReturnType<typeof createSearchStores>} SearchStores */
