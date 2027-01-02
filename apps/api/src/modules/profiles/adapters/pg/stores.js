// @ts-check
import { decideView } from '../../domain/privacy.js';

/**
 * Postgres stores of the profiles module, bound to one transaction (role `vouch_profiles`).
 * @param {import('postgres').TransactionSql} tx
 * @returns {import('../../ports.js').ProfilesStores}
 */
export function createProfilesStores(tx) {
  const PROFILE = tx`user_id, college_id, cluster_id, name, gender, interested_in, bio,
    birth_date::text AS birth_date, min_age, max_age, status, created_at, updated_at,
    only_my_college, hidden_reasons, looking_for, relationship_style,
    relationship_style_visibility, interests, drinking, smoking, workout, diet, languages,
    home_state, height_cm, course, dealbreakers, onboarding_step, onboarding_completed_at,
    visibility_mode, privacy_chosen_at, visible_fields, cover_photo_id, privacy_prompt_snoozed_until,
    college_filter, college_visibility, discovery_cluster_id, discovery_settings_version,
    activated_at, activation_seen_at, verified_students_only, face_notice_seen_at, simple_rules_at`;
  const PHOTO = tx`id, user_id, upload_id, status, position, key_1080, key_400, created_at,
    (disabled_at IS NOT NULL) AS disabled, location, target_location, face_match, face_checked_at,
    face_count`;
  /** @param {any[]} rows */
  const first = (rows) => rows[0] ?? null;

  return {
    profiles: {
      insertIfMissing: async (p) =>
        (
          await tx`INSERT INTO profiles.profiles (user_id, college_id, cluster_id, birth_date, created_at, updated_at, visibility_mode, name)
            VALUES (${p.userId}, ${p.collegeId}, ${p.clusterId}, ${p.birthDate}, ${p.at}, ${p.at}, ${p.visibilityMode ?? null}, ${p.name ?? null})
            ON CONFLICT (user_id) DO NOTHING`
        ).count === 1,
      find: async (userId) =>
        first(await tx`SELECT ${PROFILE} FROM profiles.profiles WHERE user_id = ${userId}`),
      findForUpdate: async (userId) =>
        first(
          await tx`SELECT ${PROFILE} FROM profiles.profiles WHERE user_id = ${userId} FOR UPDATE`,
        ),
      update: async (userId, fields, at) => {
        await tx`UPDATE profiles.profiles SET
            name = ${fields.name}, gender = ${fields.gender}, interested_in = ${fields.interestedIn},
            bio = ${fields.bio}, min_age = ${fields.minAge}, max_age = ${fields.maxAge},
            status = ${fields.status},
            hidden_reasons = ${
              fields.status === 'hidden'
                ? (fields.hiddenReasons ?? ['report'])
                : // 'profile_upgrade' (ADR 0051) marks a pending profile that was active; it
                  // clears itself when the profile becomes active again.
                  fields.status === 'pending' && fields.hiddenReasons?.includes('profile_upgrade')
                  ? ['profile_upgrade']
                  : []
            },
            looking_for = ${fields.lookingFor ?? null},
            relationship_style = ${fields.relationshipStyle ?? null},
            relationship_style_visibility = ${fields.relationshipStyleVisibility ?? null},
            interests = ${fields.interests ?? []}, drinking = ${fields.drinking ?? null},
            smoking = ${fields.smoking ?? null}, workout = ${fields.workout ?? null},
            diet = ${fields.diet ?? null}, languages = ${fields.languages ?? []},
            home_state = ${fields.homeState ?? null}, height_cm = ${fields.heightCm ?? null},
            course = ${fields.course ?? null}, dealbreakers = ${fields.dealbreakers ?? []},
            onboarding_step = ${fields.onboardingStep ?? 0},
            onboarding_completed_at = ${fields.onboardingCompletedAt ?? null},
            updated_at = ${at}
          WHERE user_id = ${userId}`;
      },
      // Phase 20: the privacy columns change only here (and never through `update`, so an edit
      // of another field cannot overwrite a concurrent privacy change).
      setPrivacy: async (userId, p, at) => {
        await tx`UPDATE profiles.profiles SET
            visibility_mode = CASE WHEN ${p.visibilityMode !== undefined} THEN ${p.visibilityMode ?? null} ELSE visibility_mode END,
            visible_fields = CASE WHEN ${p.visibleFields !== undefined} THEN ${p.visibleFields ?? []}::text[] ELSE visible_fields END,
            cover_photo_id = CASE WHEN ${p.coverPhotoId !== undefined} THEN ${p.coverPhotoId ?? null}::uuid ELSE cover_photo_id END,
            privacy_chosen_at = CASE WHEN ${p.chosenAt !== undefined} THEN ${p.chosenAt ?? null}::timestamptz ELSE privacy_chosen_at END,
            privacy_prompt_snoozed_until = CASE WHEN ${p.snoozedUntil !== undefined} THEN ${p.snoozedUntil ?? null}::timestamptz ELSE privacy_prompt_snoozed_until END,
            updated_at = ${at}
          WHERE user_id = ${userId}`;
      },
      // Phase 24 (ADRs 0113, 0115): the discovery settings change only here, and always bump the
      // version, so a deck built for older settings is never served (ADR 0114). The deprecated
      // `only_my_college` follows the visibility.
      setDiscoverySettings: async (userId, d, at) => {
        const [row] = await tx`UPDATE profiles.profiles SET
            discovery_cluster_id = ${d.discoveryClusterId ?? null},
            college_filter = ${d.collegeFilter},
            college_visibility = ${d.collegeVisibility},
            only_my_college = ${d.collegeVisibility === 'my_college'},
            discovery_settings_version = discovery_settings_version + 1,
            updated_at = ${at}
          WHERE user_id = ${userId}
          RETURNING discovery_settings_version`;
        return Number(row?.discoverySettingsVersion ?? 0);
      },
      // Phase 30 (ADR 0139): "Only show verified students" and the one-time notice. A change of
      // the setting bumps the settings version, so decks built before it are discarded.
      setStudentSettings: async (userId, d, at) => {
        const [row] = await tx`UPDATE profiles.profiles SET
            verified_students_only = COALESCE(${d.verifiedStudentsOnly ?? null}::boolean,
              verified_students_only),
            face_notice_seen_at = COALESCE(face_notice_seen_at, ${d.noticeSeenAt ?? null}),
            discovery_settings_version = discovery_settings_version
              + CASE WHEN ${d.verifiedStudentsOnly ?? null}::boolean IS DISTINCT FROM NULL
                  AND ${d.verifiedStudentsOnly ?? null}::boolean IS DISTINCT FROM verified_students_only
                  OR (${d.noticeSeenAt ?? null}::timestamptz IS NOT NULL AND face_notice_seen_at IS NULL)
                THEN 1 ELSE 0 END,
            updated_at = ${at}
          WHERE user_id = ${userId}
          RETURNING discovery_settings_version`;
        return Number(row?.discoverySettingsVersion ?? 0);
      },
      // Phase 24 (ADR 0118): the first activation, once.
      markActivated: async (userId, at) =>
        (
          await tx`UPDATE profiles.profiles SET activated_at = ${at}
            WHERE user_id = ${userId} AND activated_at IS NULL`
        ).count === 1,
      // Phase 24 (ADR 0117): the onboarding funnel for the dashboard. Totals only.
      funnelCounts: async () => {
        const row = first(
          await tx`SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending,
              count(*) FILTER (WHERE status = 'active')::int AS active,
              count(*) FILTER (WHERE status = 'hidden')::int AS hidden,
              count(*) FILTER (WHERE activated_at IS NOT NULL)::int AS activated,
              count(*) FILTER (WHERE activation_seen_at IS NOT NULL)::int AS activation_seen
            FROM profiles.profiles`,
        );
        return {
          pending: Number(row?.pending ?? 0),
          active: Number(row?.active ?? 0),
          hidden: Number(row?.hidden ?? 0),
          activated: Number(row?.activated ?? 0),
          activationSeen: Number(row?.activationSeen ?? 0),
        };
      },
      markActivationSeen: async (userId, at) => {
        await tx`UPDATE profiles.profiles SET activation_seen_at = COALESCE(activation_seen_at, ${at})
          WHERE user_id = ${userId}`;
      },
      // Phase 30 (ADR 0141, A3): a moderator corrected a face account's college on approving its
      // student ID. Returns null when nothing changed (a replay).
      setCollege: async (userId, collegeId, clusterId, at) => {
        const [row] = await tx`UPDATE profiles.profiles SET college_id = ${collegeId},
            cluster_id = ${clusterId},
            discovery_cluster_id = CASE WHEN discovery_cluster_id = ${clusterId} THEN NULL
              ELSE discovery_cluster_id END,
            discovery_settings_version = discovery_settings_version + 1,
            updated_at = ${at}
          WHERE user_id = ${userId} AND college_id <> ${collegeId}
          RETURNING status, discovery_settings_version`;
        return row ? { status: row.status, version: Number(row.discoverySettingsVersion) } : null;
      },
      // Phase 24 (D15): a college moved to another cluster; its students' home cluster follows.
      // A discovery cluster equal to the new home is cleared. Returns the ids that changed.
      syncCollegeCluster: async (collegeId, clusterId, at) =>
        (
          await tx`UPDATE profiles.profiles SET cluster_id = ${clusterId},
              discovery_cluster_id = CASE WHEN discovery_cluster_id = ${clusterId} THEN NULL
                ELSE discovery_cluster_id END,
              discovery_settings_version = discovery_settings_version + 1,
              updated_at = ${at}
            WHERE college_id = ${collegeId} AND cluster_id <> ${clusterId}
            RETURNING user_id, status, discovery_settings_version`
        ).map((r) => ({
          userId: /** @type {string} */ (r.userId),
          status: r.status,
          version: Number(r.discoverySettingsVersion),
        })),
      // Phase 33: set once, never cleared (flag off never makes a profile inactive).
      setSimpleRules: async (userId, at) => {
        await tx`UPDATE profiles.profiles SET simple_rules_at = COALESCE(simple_rules_at, ${at})
          WHERE user_id = ${userId}`;
      },
      // Phase 33: pending profiles the recheck job may move to the simple rules, oldest id first.
      listSimpleCandidates: async (afterUserId, limit) => {
        const rows = await tx`SELECT user_id FROM profiles.profiles
          WHERE status = 'pending' AND simple_rules_at IS NULL
            AND (onboarding_completed_at IS NOT NULL OR 'profile_upgrade' = ANY(hidden_reasons))
            AND user_id > ${afterUserId ?? '00000000-0000-0000-0000-000000000000'}
          ORDER BY user_id LIMIT ${limit}`;
        return rows.map((r) => /** @type {string} */ (r.userId));
      },
      setOnboarding: async (userId, step, completedAt, at) => {
        await tx`UPDATE profiles.profiles SET onboarding_step = ${step},
            onboarding_completed_at = ${completedAt}, updated_at = ${at}
          WHERE user_id = ${userId}`;
      },
      setHiddenReasons: async (userId, reasons) => {
        await tx`UPDATE profiles.profiles SET hidden_reasons = ${reasons} WHERE user_id = ${userId}`;
      },
      findActiveMany: async (ids) =>
        ids.length === 0
          ? []
          : /** @type {any} */ (
              await tx`SELECT ${PROFILE} FROM profiles.profiles WHERE user_id = ANY(${ids}) AND status = 'active'`
            ),
      remove: async (userId) =>
        (await tx`DELETE FROM profiles.profiles WHERE user_id = ${userId}`).count,
    },
    access: {
      /**
       * `profileViewFor` for a batch: one statement over the profile row and the published views
       * of matching and safety (ADR 0083). People not found are `none`.
       */
      viewsFor: async (viewerId, ids, now) => {
        /** @type {Map<string, import('../../domain/privacy.js').ProfileView>} */
        const out = new Map(ids.map((id) => [id, 'none']));
        if (ids.length === 0) return out;
        const rows = await tx`
          SELECT p.user_id, p.visibility_mode, (p.status = 'active') AS active,
            EXISTS (SELECT 1 FROM matching.active_matches_v m
              WHERE (m.user_low = ${viewerId} AND m.user_high = p.user_id)
                 OR (m.user_high = ${viewerId} AND m.user_low = p.user_id)) AS matched,
            EXISTS (SELECT 1 FROM safety.block_pairs_v b
              WHERE b.user_id = ${viewerId} AND b.other_id = p.user_id) AS blocked,
            EXISTS (SELECT 1 FROM safety.active_bans_v n
              WHERE n.user_id = p.user_id AND (n.expires_at IS NULL OR n.expires_at > ${now})) AS banned
          FROM profiles.profiles p WHERE p.user_id = ANY(${[...ids]}::uuid[])`;
        for (const row of rows) {
          out.set(
            /** @type {string} */ (row.userId),
            decideView({
              self: row.userId === viewerId,
              active: row.active,
              banned: row.banned,
              blocked: row.blocked,
              matched: row.matched,
              mode: row.visibilityMode,
            }),
          );
        }
        return out;
      },
    },
    photos: {
      setFaceMatch: async (id, match, at) => {
        await tx`UPDATE profiles.photos SET face_match = ${match}, face_checked_at = ${at} WHERE id = ${id}`;
      },
      setTargetLocation: async (userId, ids, target, at) =>
        ids.length === 0
          ? 0
          : (
              await tx`UPDATE profiles.photos SET target_location = ${target}, updated_at = ${at}
                WHERE user_id = ${userId} AND id = ANY(${[...ids]}::uuid[])
                  AND target_location <> ${target}`
            ).count,
      setLocation: async (id, location, keys, at) => {
        await tx`UPDATE profiles.photos SET location = ${location}, key_1080 = ${keys.w1080},
            key_400 = ${keys.w400}, updated_at = ${at} WHERE id = ${id}`;
      },
      pendingMoves: async (limit) =>
        /** @type {any} */ (
          await tx`SELECT ${PHOTO} FROM profiles.photos
            WHERE status = 'approved' AND location <> target_location
            ORDER BY updated_at LIMIT ${limit}`
        ),
      modeCounts: async () => {
        const rows = await tx`SELECT COALESCE(visibility_mode, 'unchosen') AS mode, count(*) AS n
          FROM profiles.profiles GROUP BY 1`;
        return Object.fromEntries(rows.map((r) => [String(r.mode), Number(r.n)]));
      },
      publicHiddenCount: async () =>
        Number(
          (
            await tx`SELECT count(*) AS n FROM profiles.photos ph
              JOIN profiles.profiles p ON p.user_id = ph.user_id
              WHERE ph.status = 'approved' AND ph.location = 'public'
                AND ph.target_location = 'private'`
          )[0]?.n ?? 0,
        ),
      listForUser: async (userId) =>
        /** @type {any} */ (
          await tx`SELECT ${PHOTO} FROM profiles.photos WHERE user_id = ${userId} ORDER BY position, created_at`
        ),
      findForUpdate: async (id) =>
        first(await tx`SELECT ${PHOTO} FROM profiles.photos WHERE id = ${id} FOR UPDATE`),
      listForUserForUpdate: async (userId) =>
        /** @type {any} */ (
          await tx`SELECT ${PHOTO} FROM profiles.photos WHERE user_id = ${userId}
            ORDER BY position, created_at FOR UPDATE`
        ),
      setPosition: async (id, position, at) => {
        await tx`UPDATE profiles.photos SET position = ${position}, updated_at = ${at} WHERE id = ${id}`;
      },
      insert: async (p) => {
        await tx`INSERT INTO profiles.photos (id, user_id, upload_id, status, position, key_1080, key_400, created_at, updated_at)
          VALUES (${p.id}, ${p.userId}, ${p.id}, ${p.status}, ${p.position}, ${p.key1080}, ${p.key400}, ${p.at}, ${p.at})
          ON CONFLICT (id) DO NOTHING`;
      },
      setFaceCount: async (id, count) => {
        await tx`UPDATE profiles.photos SET face_count = ${count} WHERE id = ${id}`;
      },
      setStatus: async (id, status, keys, at) => {
        await tx`UPDATE profiles.photos SET status = ${status}, key_1080 = ${keys?.w1080 ?? null},
            key_400 = ${keys?.w400 ?? null}, updated_at = ${at}
          WHERE id = ${id}`;
      },
      approvedForUsers: async (ids) =>
        ids.length === 0
          ? []
          : /** @type {any} */ (
              await tx`SELECT ${PHOTO} FROM profiles.photos
                WHERE user_id = ANY(${ids}) AND status = 'approved' AND disabled_at IS NULL
                ORDER BY position, created_at`
            ),
      // Phase 15A ("disable first"): a reported photo is off every card until restored.
      setDisabled: async (userId, photoIds, at) =>
        photoIds.length === 0
          ? 0
          : (
              await tx`UPDATE profiles.photos SET disabled_at = ${at}
                WHERE user_id = ${userId} AND id = ANY(${photoIds})`
            ).count,
    },
    sections: {
      listForUser: async (userId) =>
        /** @type {any} */ (
          await tx`SELECT user_id, type, schema_version, data, position FROM profiles.profile_sections
            WHERE user_id = ${userId} ORDER BY position, type`
        ),
      listForUsers: async (ids) =>
        ids.length === 0
          ? []
          : /** @type {any} */ (
              await tx`SELECT user_id, type, schema_version, data, position FROM profiles.profile_sections
                WHERE user_id = ANY(${ids}) ORDER BY position, type`
            ),
      remove: async (userId, type) =>
        (
          await tx`DELETE FROM profiles.profile_sections WHERE user_id = ${userId} AND type = ${type}`
        ).count,
      upsert: async (s) => {
        await tx`INSERT INTO profiles.profile_sections (user_id, type, schema_version, data, position, updated_at)
          VALUES (${s.userId}, ${s.type}, ${s.schemaVersion}, ${tx.json(/** @type {any} */ (s.data))}, ${s.position}, ${s.at})
          ON CONFLICT (user_id, type) DO UPDATE SET schema_version = EXCLUDED.schema_version,
            data = EXCLUDED.data, position = EXCLUDED.position, updated_at = EXCLUDED.updated_at`;
      },
    },
    colleges: {
      byIds: async (ids) =>
        ids.length === 0
          ? []
          : /** @type {any} */ (
              await tx`SELECT id, name, cluster_id, short_name FROM platform.colleges_v WHERE id = ANY(${ids})`
            ),
    },
    // Phase 24 (ADR 0113): clusters a student may discover in. Counts stay inside the server.
    clusters: {
      list: async () =>
        /** @type {any} */ (
          await tx`SELECT id, name, city FROM platform.campus_clusters_v ORDER BY name LIMIT 500`
        ),
      byId: async (id) =>
        first(await tx`SELECT id, name, city FROM platform.campus_clusters_v WHERE id = ${id}`),
      activeCounts: async () =>
        new Map(
          (
            await tx`SELECT cluster_id, count(*)::int AS n FROM profiles.profiles
              WHERE status = 'active' GROUP BY cluster_id`
          ).map((r) => [/** @type {string} */ (r.clusterId), Number(r.n)]),
        ),
      // Phase 24 (D15): colleges whose students' home cluster no longer matches the college's.
      collegeMoves: async () =>
        /** @type {any} */ (
          await tx`SELECT DISTINCT p.college_id, c.cluster_id
            FROM profiles.profiles p
            JOIN platform.colleges_v c ON c.id = p.college_id
            WHERE p.cluster_id <> c.cluster_id
            LIMIT 100`
        ),
    },
  };
}
