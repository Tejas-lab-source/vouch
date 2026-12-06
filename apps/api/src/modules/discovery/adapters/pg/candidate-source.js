// @ts-check

/**
 * @param {any} row
 * @returns {import('../../ports.js').Candidate}
 */
const toCandidate = (row) => ({
  userId: row.userId,
  collegeId: row.collegeId,
  gender: row.gender,
  interestedIn: row.interestedIn,
  age: row.age,
  minAge: row.minAge,
  maxAge: row.maxAge,
  lastActiveAt: row.lastActiveAt.toISOString(),
  createdAt: row.createdAt.toISOString(),
  approvedPhotos: row.approvedPhotos,
  onlyMyCollege: row.onlyMyCollege ?? false,
  // Phase 17 (ADR 0059): Profile v2 features. Absent on a row from an older view.
  lookingFor: row.lookingFor ?? null,
  interests: row.interests ?? [],
  drinking: row.drinking ?? null,
  smoking: row.smoking ?? null,
  workout: row.workout ?? null,
  diet: row.diet ?? null,
  languages: row.languages ?? [],
  course: row.course ?? null,
  dealbreakers: row.dealbreakers ?? [],
  relationshipStyle: row.relationshipStyle ?? null,
});

/**
 * `CandidateSource` on the published views, as `vouch_discovery` (read only). The candidate
 * query reads one cluster only and runs on the read replica when one is configured.
 * @param {{ db: import('../../../../platform/db.js').Database }} deps
 * @returns {import('../../ports.js').CandidateSource}
 */
export function createCandidateSource({ db }) {
  /** @type {Map<string, { at: number, value: any }>} */
  const featureMemo = new Map();
  const FEATURE_MEMO_MS = 5 * 60_000;
  /** @param {Date} today */
  const day = (today) => today.toISOString().slice(0, 10);

  return {
    viewer: async (userId, today) => {
      const [row] = await db.read(
        'discovery',
        (tx) => tx`
          SELECT c.user_id, c.college_id, c.cluster_id, c.gender, c.interested_in,
            date_part('year', age(${day(today)}::date, c.birth_date))::int AS age,
            c.min_age, c.max_age, c.last_active_at, c.created_at, c.approved_photos::int,
            c.only_my_college,
            c.looking_for, c.interests::int[] AS interests, c.drinking, c.smoking,
            c.workout, c.diet, c.languages::int[] AS languages, c.course::int AS course,
            c.dealbreakers, c.relationship_style
          FROM profiles.candidates_v c
          JOIN identity.active_users_v u ON u.id = c.user_id
          WHERE c.user_id = ${userId}`,
      );
      return row ? { ...toCandidate(row), clusterId: row.clusterId } : null;
    },

    candidates: (viewer, today, limit) =>
      db.read(
        'discovery',
        async (tx) =>
          (
            await tx`
              SELECT c.user_id, c.college_id, c.gender, c.interested_in, a.age,
                c.min_age, c.max_age, c.last_active_at, c.created_at, c.approved_photos::int,
                c.only_my_college,
                c.looking_for, c.interests::int[] AS interests, c.drinking, c.smoking,
                c.workout, c.diet, c.languages::int[] AS languages, c.course::int AS course,
                c.dealbreakers, c.relationship_style
              FROM profiles.candidates_v c
              JOIN identity.active_users_v u ON u.id = c.user_id
              CROSS JOIN LATERAL (
                SELECT date_part('year', age(${day(today)}::date, c.birth_date))::int AS age
              ) a
              WHERE c.cluster_id = ${viewer.clusterId}
                AND c.user_id <> ${viewer.userId}
                AND c.gender = ANY(${viewer.interestedIn}::smallint[])
                AND ${viewer.gender}::smallint = ANY(c.interested_in)
                AND a.age BETWEEN ${viewer.minAge} AND ${viewer.maxAge}
                AND ${viewer.age} BETWEEN c.min_age AND c.max_age
                AND (NOT ${viewer.onlyMyCollege ?? false}::boolean OR c.college_id = ${viewer.collegeId})
                AND (NOT c.only_my_college OR c.college_id = ${viewer.collegeId})
                AND NOT EXISTS (SELECT 1 FROM matching.seen_v s
                  WHERE s.swiper_id = ${viewer.userId} AND s.target_id = c.user_id)
                AND NOT EXISTS (SELECT 1 FROM safety.block_pairs_v b
                  WHERE b.user_id = ${viewer.userId} AND b.other_id = c.user_id)
              ORDER BY c.last_active_at DESC
              LIMIT ${limit}`
          ).map(toCandidate),
        { replica: true },
      ),

    // Phase 17 (ADR 0059): unanswered incoming likes per person, counts only, from matching's
    // published view. People with none are absent.
    pendingLikes: async (ids) =>
      ids.length === 0
        ? new Map()
        : new Map(
            (
              await db.read(
                'discovery',
                (tx) => tx`SELECT user_id, pending FROM matching.like_backlog_v
                  WHERE user_id = ANY(${ids})`,
                { replica: true },
              )
            ).map((row) => [/** @type {string} */ (row.userId), Number(row.pending)]),
          ),

    // Phase 17, Stage 2 (ADR 0060): the features of the cards a student was shown or swiped on.
    // People who are no longer active are absent (nothing is learned from them).
    featuresOf: async (ids) => {
      // Phase 17 follow-up (ADR 0063): the same few hundred cards are shown to many students, and
      // each shown page and swipe would otherwise cost a transaction. Features are remembered for
      // five minutes in this process (counters are statistics; a profile edit is picked up soon).
      const found = new Map();
      /** @type {string[]} */
      const missing = [];
      const now = Date.now();
      for (const id of new Set(ids)) {
        const hit = featureMemo.get(id);
        if (hit && now - hit.at < FEATURE_MEMO_MS) found.set(id, hit.value);
        else missing.push(id);
      }
      if (missing.length > 0) {
        const rows = await db.read(
          'discovery',
          (tx) => tx`SELECT c.user_id, c.looking_for, c.interests::int[] AS interests,
              c.drinking, c.smoking, c.workout, c.diet, c.course::int AS course
            FROM profiles.candidates_v c WHERE c.user_id = ANY(${missing}::uuid[])`,
          { replica: true },
        );
        if (featureMemo.size > 20_000) featureMemo.clear();
        for (const row of rows) {
          const value = {
            lookingFor: row.lookingFor ?? null,
            interests: row.interests ?? [],
            drinking: row.drinking ?? null,
            smoking: row.smoking ?? null,
            workout: row.workout ?? null,
            diet: row.diet ?? null,
            course: row.course ?? null,
          };
          featureMemo.set(/** @type {string} */ (row.userId), { at: now, value });
          found.set(/** @type {string} */ (row.userId), value);
        }
      }
      return found;
    },

    // Phase 17 (cold deck): the cluster's most recently active people, not tied to a viewer.
    clusterPool: (clusterId, today, limit) =>
      db.read(
        'discovery',
        async (tx) =>
          (
            await tx`
              SELECT c.user_id, c.college_id, c.gender, c.interested_in, a.age,
                c.min_age, c.max_age, c.last_active_at, c.created_at, c.approved_photos::int,
                c.only_my_college,
                c.looking_for, c.interests::int[] AS interests, c.drinking, c.smoking,
                c.workout, c.diet, c.languages::int[] AS languages, c.course::int AS course,
                c.dealbreakers, c.relationship_style
              FROM profiles.candidates_v c
              JOIN identity.active_users_v u ON u.id = c.user_id
              CROSS JOIN LATERAL (
                SELECT date_part('year', age(${day(today)}::date, c.birth_date))::int AS age
              ) a
              WHERE c.cluster_id = ${clusterId}
              ORDER BY c.last_active_at DESC
              LIMIT ${limit}`
          ).map(toCandidate),
        { replica: true },
      ),

    // Read time (Phase 15A): people in `ids` the viewer may no longer see because of
    // "only my college" (either side), even from a deck built before the setting changed.
    otherCollegeOnlyAmong: async (viewer, ids) =>
      ids.length === 0
        ? new Set()
        : new Set(
            (
              await db.read(
                'discovery',
                (tx) => tx`SELECT c.user_id FROM profiles.candidates_v c
                  WHERE c.user_id = ANY(${ids}) AND c.college_id <> ${viewer.collegeId}
                    AND (c.only_my_college OR ${viewer.onlyMyCollege ?? false}::boolean)`,
              )
            ).map((row) => /** @type {string} */ (row.userId)),
          ),

    // Phase 17 follow-up (ADR 0063): the whole read-time safety check for one page of a deck, in
    // ONE statement (one transaction, on the primary). It answers "is the viewer still active?" and,
    // for each id, whether the person may still be shown: an active profile and account, not banned,
    // not blocked either way, not already swiped (a match that was ended stays swiped), and not
    // hidden by "only my college". It also returns each person's public id, so no second lookup is
    // needed. Anything it does not return is not shown.
    readCheck: async (viewerId, ids, now) => {
      const rows = await db.read(
        'discovery',
        (tx) => tx`
          WITH v AS (
            SELECT c.user_id, c.college_id, c.only_my_college
            FROM profiles.candidates_v c
            JOIN identity.active_users_v u ON u.id = c.user_id
            WHERE c.user_id = ${viewerId})
          SELECT true AS is_viewer, NULL::uuid AS user_id, NULL::text AS public_id FROM v
          UNION ALL
          SELECT false, c.user_id, u.public_id
          FROM v
          JOIN profiles.candidates_v c ON c.user_id = ANY(${[...ids]}::uuid[]) AND c.user_id <> v.user_id
          JOIN identity.active_users_v u ON u.id = c.user_id
          WHERE NOT (c.college_id <> v.college_id AND (c.only_my_college OR v.only_my_college))
            AND NOT EXISTS (SELECT 1 FROM safety.block_pairs_v b
              WHERE b.user_id = v.user_id AND b.other_id = c.user_id)
            AND NOT EXISTS (SELECT 1 FROM safety.active_bans_v n
              WHERE n.user_id = c.user_id AND (n.expires_at IS NULL OR n.expires_at > ${now}))
            AND NOT EXISTS (SELECT 1 FROM matching.seen_v s
              WHERE s.swiper_id = v.user_id AND s.target_id = c.user_id)`,
      );
      return {
        viewerActive: rows.some((row) => row.isViewer),
        allowed: new Map(
          rows
            .filter((row) => !row.isViewer)
            .map((row) => [
              /** @type {string} */ (row.userId),
              /** @type {string} */ (row.publicId),
            ]),
        ),
      };
    },

    // Phase 18 (Radar, ADRs 0063, 0067): the people in `ids` the viewer may be shown right now, with
    // the data the preference filters need. The SQL is the read check of `readCheck` (active
    // profile and account, college rule, blocks both ways, bans) and "not already swiped", except
    // for `exempt` ids (active matches), which skip only the swiped rule. A person who PASSED the viewer
    // is excluded too; one who LIKED the viewer (and whom the viewer has not swiped on) is not. One statement, primary.
    eligibleAmong: async (viewer, ids, exempt, now) =>
      ids.length === 0
        ? []
        : (
            await db.read(
              'discovery',
              (tx) => tx`
                SELECT c.user_id, u.public_id, c.college_id, c.gender, c.interested_in, a.age,
                  c.min_age, c.max_age, c.last_active_at, c.created_at, c.approved_photos::int,
                  c.only_my_college,
                  c.looking_for, c.interests::int[] AS interests, c.drinking, c.smoking,
                  c.workout, c.diet, c.languages::int[] AS languages, c.course::int AS course,
                  c.dealbreakers, c.relationship_style
                FROM profiles.candidates_v c
                JOIN identity.active_users_v u ON u.id = c.user_id
                CROSS JOIN LATERAL (
                  SELECT date_part('year', age(${day(now)}::date, c.birth_date))::int AS age
                ) a
                WHERE c.user_id = ANY(${[...ids]}::uuid[]) AND c.user_id <> ${viewer.userId}
                  AND c.cluster_id = ${viewer.clusterId}
                  AND NOT (c.college_id <> ${viewer.collegeId}
                    AND (c.only_my_college OR ${viewer.onlyMyCollege ?? false}::boolean))
                  AND NOT EXISTS (SELECT 1 FROM safety.block_pairs_v b
                    WHERE b.user_id = ${viewer.userId} AND b.other_id = c.user_id)
                  AND NOT EXISTS (SELECT 1 FROM safety.active_bans_v n
                    WHERE n.user_id = c.user_id AND (n.expires_at IS NULL OR n.expires_at > ${now}))
                  AND (c.user_id = ANY(${[...exempt]}::uuid[])
                    OR (NOT EXISTS (SELECT 1 FROM matching.seen_v s
                        WHERE s.swiper_id = ${viewer.userId} AND s.target_id = c.user_id)
                      AND NOT (EXISTS (SELECT 1 FROM matching.seen_v s
                          WHERE s.swiper_id = c.user_id AND s.target_id = ${viewer.userId})
                        AND NOT EXISTS (SELECT 1 FROM matching.likes_in_v l
                          WHERE l.user_id = ${viewer.userId} AND l.swiper_id = c.user_id))))`,
            )
          ).map((row) => ({ ...toCandidate(row), publicId: /** @type {string} */ (row.publicId) })),

    swipedAmong: async (viewerId, ids) =>
      ids.length === 0
        ? new Set()
        : new Set(
            (
              await db.read(
                'discovery',
                (tx) => tx`SELECT target_id FROM matching.seen_v
                  WHERE swiper_id = ${viewerId} AND target_id = ANY(${ids})`,
                { replica: true },
              )
            ).map((row) => /** @type {string} */ (row.targetId)),
          ),
  };
}
