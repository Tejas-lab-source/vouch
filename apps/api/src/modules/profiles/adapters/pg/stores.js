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
    visibility_mode, privacy_chosen_at, visible_fields, cover_photo_id, privacy_prompt_snoozed_until`;
  const PHOTO = tx`id, user_id, upload_id, status, position, key_1080, key_400, created_at,
    (disabled_at IS NOT NULL) AS disabled, location, target_location, face_match, face_checked_at`;
  /** @param {any[]} rows */
  const first = (rows) => rows[0] ?? null;

  return {
    profiles: {
      insertIfMissing: async (p) =>
        (
          await tx`INSERT INTO profiles.profiles (user_id, college_id, cluster_id, birth_date, created_at, updated_at, visibility_mode)
            VALUES (${p.userId}, ${p.collegeId}, ${p.clusterId}, ${p.birthDate}, ${p.at}, ${p.at}, ${p.visibilityMode ?? null})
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
            status = ${fields.status}, only_my_college = ${fields.onlyMyCollege ?? false},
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
  };
}
