// @ts-check

/**
 * Postgres stores of the clubs module, bound to one transaction (role `vouch_clubs`).
 * Rows come back camel-cased by the platform's postgres client.
 * @param {import('postgres').TransactionSql} tx
 */
export function createClubsStores(tx) {
  /** @param {any} rows */
  const one = (rows) => /** @type {any} */ (rows[0] ?? null);
  return {
    clubs: {
      /** @param {string} id */
      find: async (id) => one(await tx`SELECT * FROM clubs.clubs WHERE id = ${id}`),
      /** @param {string} id */
      findForUpdate: async (id) =>
        one(await tx`SELECT * FROM clubs.clubs WHERE id = ${id} FOR UPDATE`),
      /** @param {readonly string[]} ids */
      byIds: async (ids) =>
        ids.length === 0
          ? []
          : /** @type {any[]} */ (await tx`SELECT * FROM clubs.clubs WHERE id = ANY(${ids})`),
      /** @param {string | null} collegeId @param {string} normalised */
      findByName: async (collegeId, normalised) =>
        one(
          await tx`SELECT * FROM clubs.clubs
            WHERE COALESCE(college_id, '00000000-0000-0000-0000-000000000000'::uuid)
                = COALESCE(${collegeId}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
              AND name_normalised = ${normalised}`,
        ),
      /** Names in this college that share a word with the proposal (for the moderator). @param {string} collegeId @param {string[]} words */
      similar: async (collegeId, words) =>
        words.length === 0
          ? []
          : /** @type {any[]} */ (
              await tx`SELECT name FROM clubs.clubs WHERE college_id = ${collegeId}
                AND string_to_array(name_normalised, ' ') && ${words}::text[] LIMIT 5`
            ),
      /** @param {{ collegeId: string, q: string | null, after: string | null, limit: number }} q */
      listForCollege: async ({ collegeId, q, after, limit }) =>
        /** @type {any[]} */ (
          await tx`SELECT * FROM clubs.clubs
            WHERE college_id = ${collegeId} AND status = 'active' AND disabled_at IS NULL
              AND (${q}::text IS NULL OR name_normalised LIKE '%' || ${q} || '%')
              AND (${after}::text IS NULL OR name_normalised > ${after})
            ORDER BY name_normalised LIMIT ${limit}`
        ),
      /** @param {{ status: string, q: string | null, after: string | null, limit: number }} q */
      list: async ({ status, q, after, limit }) =>
        /** @type {any[]} */ (
          await tx`SELECT c.*, (SELECT count(*)::int FROM clubs.grants g
                WHERE g.club_id = c.id AND g.ended_at IS NULL) AS active_posters
            FROM clubs.clubs c
            WHERE c.status = ${status}
              AND (${q}::text IS NULL OR c.name_normalised LIKE '%' || ${q} || '%')
              AND (${after}::text IS NULL OR c.name_normalised > ${after})
            ORDER BY c.name_normalised LIMIT ${limit}`
        ),
      /** @param {any} c */
      insert: async (c) => {
        await tx`INSERT INTO clubs.clubs (id, college_id, name, name_normalised, category, about,
            instagram_url, website_url, logo_upload_id, created_at, updated_at)
          VALUES (${c.id}, ${c.collegeId}, ${c.name}, ${c.nameNormalised}, ${c.category}, ${c.about},
            ${c.instagramUrl ?? null}, ${c.websiteUrl ?? null}, ${c.logoUploadId ?? null}, ${c.at}, ${c.at})`;
      },
      /** @param {string} id @param {any} f */
      update: async (id, f) => {
        await tx`UPDATE clubs.clubs SET
            name = COALESCE(${f.name ?? null}, name),
            name_normalised = COALESCE(${f.nameNormalised ?? null}, name_normalised),
            category = COALESCE(${f.category ?? null}, category),
            about = COALESCE(${f.about ?? null}, about),
            instagram_url = CASE WHEN ${f.instagramUrl !== undefined} THEN ${f.instagramUrl ?? null} ELSE instagram_url END,
            website_url = CASE WHEN ${f.websiteUrl !== undefined} THEN ${f.websiteUrl ?? null} ELSE website_url END,
            updated_at = ${f.at}
          WHERE id = ${id}`;
      },
      /** @param {string} id @param {{ hidden: boolean, reason: string | null, at: Date }} v */
      setHidden: async (id, { hidden, reason, at }) => {
        await tx`UPDATE clubs.clubs SET status = ${hidden ? 'hidden' : 'active'},
            hidden_reason = ${hidden ? reason : null}, updated_at = ${at} WHERE id = ${id}`;
      },
      /** @param {string} id @param {Date | null} at */
      setDisabled: async (id, at) =>
        (await tx`UPDATE clubs.clubs SET disabled_at = ${at} WHERE id = ${id}`).count === 1,
      /** @param {string} uploadId @param {{ key400: string, key1080: string }} keys */
      setLogo: async (uploadId, { key400, key1080 }) =>
        /** @type {any[]} */ (
          await tx`UPDATE clubs.clubs SET logo_key400 = ${key400}, logo_key1080 = ${key1080}
            WHERE logo_upload_id = ${uploadId} RETURNING id`
        ),
      /** @param {string} id @param {{ uploadId: string, key400: string | null, key1080: string | null }} logo */
      setLogoFor: async (id, { uploadId, key400, key1080 }) => {
        await tx`UPDATE clubs.clubs SET logo_upload_id = ${uploadId}, logo_key400 = ${key400},
            logo_key1080 = ${key1080} WHERE id = ${id}`;
      },
    },

    requests: {
      /** @param {any} r */
      insert: async (r) =>
        (
          await tx`INSERT INTO clubs.access_requests (id, user_id, college_id, kind, club_id,
              proposed_name, proposed_category, proposed_about, proposed_logo_upload_id, role_in_club,
              club_link, coordinator_enc, proof_key, guidelines_version, created_at)
            VALUES (${r.id}, ${r.userId}, ${r.collegeId}, ${r.kind}, ${r.clubId ?? null},
              ${r.proposedName ?? null}, ${r.proposedCategory ?? null}, ${r.proposedAbout ?? null},
              ${r.proposedLogoUploadId ?? null}, ${r.roleInClub}, ${r.clubLink},
              ${r.coordinatorEnc ?? null}, ${r.proofKey ?? null}, ${r.guidelinesVersion}, ${r.at})
            ON CONFLICT DO NOTHING`
        ).count === 1,
      /** @param {string} id */
      find: async (id) => one(await tx`SELECT * FROM clubs.access_requests WHERE id = ${id}`),
      /** @param {string} id */
      findForUpdate: async (id) =>
        one(await tx`SELECT * FROM clubs.access_requests WHERE id = ${id} FOR UPDATE`),
      /** @param {string} userId */
      openFor: async (userId) =>
        one(
          await tx`SELECT * FROM clubs.access_requests WHERE user_id = ${userId} AND status = 'pending'`,
        ),
      /** @param {string} userId */
      ofUser: async (userId) =>
        /** @type {any[]} */ (
          await tx`SELECT r.*, c.name AS club_name FROM clubs.access_requests r
            LEFT JOIN clubs.clubs c ON c.id = r.club_id
            WHERE r.user_id = ${userId} ORDER BY r.created_at DESC LIMIT 50`
        ),
      /** @param {{ status: string, after: { at: Date, id: string } | null, limit: number }} q */
      list: async ({ status, after, limit }) =>
        /** @type {any[]} */ (
          await tx`SELECT r.*, c.name AS club_name FROM clubs.access_requests r
            LEFT JOIN clubs.clubs c ON c.id = r.club_id
            WHERE r.status = ${status}
              AND (${after?.at ?? null}::timestamptz IS NULL OR (r.created_at, r.id) > (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
            ORDER BY r.created_at, r.id LIMIT ${limit}`
        ),
      /** @param {string} id @param {any} d */
      decide: async (id, d) =>
        (
          await tx`UPDATE clubs.access_requests SET status = ${d.status}, decision_reason = ${d.reason},
              decided_by = ${d.by}, decided_at = ${d.at}, club_id = COALESCE(${d.clubId ?? null}, club_id),
              purge_evidence_after = ${d.purgeAfter}
            WHERE id = ${id} AND status = 'pending'`
        ).count === 1,
      /** Closes a user's open request (ban, deletion, graduation). @param {string} userId @param {Date} at */
      withdrawOpen: async (userId, at) =>
        (
          await tx`UPDATE clubs.access_requests SET status = 'withdrawn', decided_at = ${at},
              decision_reason = 'Closed automatically.', purge_evidence_after = ${at}
            WHERE user_id = ${userId} AND status = 'pending'`
        ).count,
      /** @param {Date} now @param {number} limit */
      evidenceDue: async (now, limit) =>
        /** @type {any[]} */ (
          await tx`SELECT id, proof_key FROM clubs.access_requests
            WHERE purge_evidence_after <= ${now}
              AND (proof_key IS NOT NULL OR coordinator_enc IS NOT NULL)
            LIMIT ${limit}`
        ),
      /** @param {readonly string[]} ids */
      dropEvidence: async (ids) => {
        if (ids.length === 0) return;
        await tx`UPDATE clubs.access_requests SET proof_key = NULL, coordinator_enc = NULL
          WHERE id = ANY(${ids})`;
      },
      /** @param {string} userId */
      eraseUser: async (userId) => {
        // Requests behind a grant stay (the grant's record), without their evidence.
        const kept = /** @type {any[]} */ (
          await tx`UPDATE clubs.access_requests r SET proof_key = NULL, coordinator_enc = NULL
            FROM clubs.access_requests prev
            WHERE r.id = prev.id AND r.user_id = ${userId}
              AND (prev.proof_key IS NOT NULL OR prev.coordinator_enc IS NOT NULL)
              AND EXISTS (SELECT 1 FROM clubs.grants g WHERE g.request_id = r.id)
            RETURNING prev.proof_key`
        );
        const gone = /** @type {any[]} */ (
          await tx`DELETE FROM clubs.access_requests r WHERE r.user_id = ${userId}
            AND NOT EXISTS (SELECT 1 FROM clubs.grants g WHERE g.request_id = r.id)
            RETURNING proof_key`
        );
        return [...kept, ...gone];
      },
    },

    grants: {
      /** @param {any} g */
      insert: async (g) => {
        await tx`INSERT INTO clubs.grants (id, user_id, club_id, request_id, starts_at, expires_at)
          VALUES (${g.id}, ${g.userId}, ${g.clubId}, ${g.requestId}, ${g.startsAt}, ${g.expiresAt})`;
      },
      /** @param {string} clubId */
      activeCount: async (clubId) =>
        Number(
          one(
            await tx`SELECT count(*)::int AS n FROM clubs.grants
              WHERE club_id = ${clubId} AND ended_at IS NULL`,
          )?.n ?? 0,
        ),
      /** @param {string} userId */
      activeFor: async (userId) =>
        /** @type {any[]} */ (
          await tx`SELECT * FROM clubs.grants WHERE user_id = ${userId} AND ended_at IS NULL
            ORDER BY starts_at`
        ),
      /** @param {string} userId @param {string} clubId */
      activeOf: async (userId, clubId) =>
        one(
          await tx`SELECT * FROM clubs.grants WHERE user_id = ${userId} AND club_id = ${clubId}
            AND ended_at IS NULL`,
        ),
      /** @param {string} id */
      find: async (id) => one(await tx`SELECT * FROM clubs.grants WHERE id = ${id}`),
      /** @param {string} id @param {{ reason: string, by: string | null, at: Date }} e */
      end: async (id, { reason, by, at }) =>
        one(
          await tx`UPDATE clubs.grants SET ended_at = ${at}, end_reason = ${reason}, ended_by = ${by}
            WHERE id = ${id} AND ended_at IS NULL RETURNING *`,
        ),
      /** @param {string} userId @param {{ reason: string, at: Date }} e */
      endAllFor: async (userId, { reason, at }) =>
        /** @type {any[]} */ (
          await tx`UPDATE clubs.grants SET ended_at = ${at}, end_reason = ${reason}
            WHERE user_id = ${userId} AND ended_at IS NULL RETURNING *`
        ),
      /** @param {Date} now @param {number} limit */
      expired: async (now, limit) =>
        /** @type {any[]} */ (
          await tx`SELECT * FROM clubs.grants WHERE ended_at IS NULL AND expires_at <= ${now}
            LIMIT ${limit}`
        ),
      /** @param {Date} before @param {number} limit */
      toRemind: async (before, limit) =>
        /** @type {any[]} */ (
          await tx`SELECT g.*, c.name AS club_name FROM clubs.grants g
            JOIN clubs.clubs c ON c.id = g.club_id
            WHERE g.ended_at IS NULL AND g.reminded_at IS NULL AND g.expires_at <= ${before}
            LIMIT ${limit}`
        ),
      /** @param {string} id @param {Date} at */
      markReminded: async (id, at) => {
        await tx`UPDATE clubs.grants SET reminded_at = ${at} WHERE id = ${id}`;
      },
      /** @param {{ clubId: string | null, after: { at: Date, id: string } | null, limit: number }} q */
      listActive: async ({ clubId, after, limit }) =>
        /** @type {any[]} */ (
          await tx`SELECT g.*, c.name AS club_name FROM clubs.grants g
            JOIN clubs.clubs c ON c.id = g.club_id
            WHERE g.ended_at IS NULL AND (${clubId}::uuid IS NULL OR g.club_id = ${clubId}::uuid)
              AND (${after?.at ?? null}::timestamptz IS NULL OR (g.starts_at, g.id) > (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
            ORDER BY g.starts_at, g.id LIMIT ${limit}`
        ),
      /** @param {string} userId */
      ofUser: async (userId) =>
        /** @type {any[]} */ (
          await tx`SELECT * FROM clubs.grants WHERE user_id = ${userId} ORDER BY starts_at`
        ),
    },

    guidelines: {
      /** @param {string} userId @param {string} version @param {Date} at */
      accept: async (userId, version, at) => {
        await tx`INSERT INTO clubs.guideline_acceptances (user_id, version, accepted_at)
          VALUES (${userId}, ${version}, ${at}) ON CONFLICT DO NOTHING`;
      },
      /** @param {string} userId */
      ofUser: async (userId) =>
        /** @type {any[]} */ (
          await tx`SELECT version, accepted_at FROM clubs.guideline_acceptances
            WHERE user_id = ${userId} ORDER BY accepted_at`
        ),
      /** @param {string} userId */
      erase: async (userId) => {
        await tx`DELETE FROM clubs.guideline_acceptances WHERE user_id = ${userId}`;
      },
    },

    colleges: {
      /** Public college names and cities (platform.colleges_v, through vouch_views). @param {readonly string[]} ids */
      byIds: async (ids) =>
        ids.length === 0
          ? []
          : /** @type {any[]} */ (
              await tx`SELECT id, name, city FROM platform.colleges_v WHERE id = ANY(${ids})`
            ),
    },

    images: {
      /** @param {{ uploadId: string, purpose: string, status: string, key400?: string | null, key1080?: string | null, at: Date }} i */
      record: async (i) => {
        await tx`INSERT INTO clubs.approved_images (upload_id, purpose, status, key400, key1080, at)
          VALUES (${i.uploadId}, ${i.purpose}, ${i.status}, ${i.key400 ?? null}, ${i.key1080 ?? null}, ${i.at})
          ON CONFLICT (upload_id) DO NOTHING`;
      },
      /** @param {readonly string[]} uploadIds */
      byIds: async (uploadIds) =>
        uploadIds.length === 0
          ? []
          : /** @type {any[]} */ (
              await tx`SELECT * FROM clubs.approved_images WHERE upload_id = ANY(${uploadIds})`
            ),
      /** @param {readonly string[]} uploadIds */
      remove: async (uploadIds) => {
        if (uploadIds.length > 0) {
          await tx`DELETE FROM clubs.approved_images WHERE upload_id = ANY(${uploadIds})`;
        }
      },
    },

    mutes: {
      /** @param {string} userId @param {string} clubId */
      has: async (userId, clubId) =>
        Boolean(
          one(
            await tx`SELECT 1 AS x FROM clubs.mutes WHERE user_id = ${userId} AND club_id = ${clubId}`,
          ),
        ),
      /** @param {string} userId @param {string} clubId @param {Date} at */
      add: async (userId, clubId, at) => {
        await tx`INSERT INTO clubs.mutes (user_id, club_id, created_at) VALUES (${userId}, ${clubId}, ${at})
          ON CONFLICT DO NOTHING`;
      },
      /** @param {string} userId @param {string} clubId */
      remove: async (userId, clubId) => {
        await tx`DELETE FROM clubs.mutes WHERE user_id = ${userId} AND club_id = ${clubId}`;
      },
      /** @param {string} userId */
      ofUser: async (userId) =>
        /** @type {any[]} */ (
          await tx`SELECT club_id, created_at FROM clubs.mutes WHERE user_id = ${userId}
            ORDER BY created_at DESC LIMIT 200`
        ),
      /** @param {string} userId */
      erase: async (userId) => {
        await tx`DELETE FROM clubs.mutes WHERE user_id = ${userId}`;
      },
    },

    pii: {
      /** @param {any} e */
      log: async (e) => {
        await tx`INSERT INTO platform.pii_access_log (subject_id, data_kind, purpose, actor_type,
            actor_id, reference, accessed_at)
          VALUES (${e.subjectId}, ${e.kind}, ${e.purpose}, ${e.actorType}, ${e.actorId ?? null},
            ${e.reference ?? null}, ${e.at})`;
      },
    },
  };
}

/** @typedef {ReturnType<typeof createClubsStores>} ClubsStores */
