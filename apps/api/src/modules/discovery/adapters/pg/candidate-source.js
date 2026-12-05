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
    featuresOf: async (ids) =>
      ids.length === 0
        ? new Map()
        : new Map(
            (
              await db.read(
                'discovery',
                (tx) => tx`SELECT c.user_id, c.looking_for, c.interests::int[] AS interests,
                    c.drinking, c.smoking, c.workout, c.diet, c.course::int AS course
                  FROM profiles.candidates_v c WHERE c.user_id = ANY(${[...ids]}::uuid[])`,
                { replica: true },
              )
            ).map((row) => [
              /** @type {string} */ (row.userId),
              {
                lookingFor: row.lookingFor ?? null,
                interests: row.interests ?? [],
                drinking: row.drinking ?? null,
                smoking: row.smoking ?? null,
                workout: row.workout ?? null,
                diet: row.diet ?? null,
                course: row.course ?? null,
              },
            ]),
          ),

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
