// @ts-check

/**
 * Postgres stores of the media module, bound to one transaction (role `vouch_media`).
 * @param {import('postgres').TransactionSql} tx
 * @returns {import('../../ports.js').MediaStores}
 */
export function createMediaStores(tx) {
  const COLUMNS = tx`id, user_id, raw_key, content_type, max_bytes, status, photo_key, error_code, created_at, purpose, face_count`;
  return {
    uploads: {
      insert: async (u) => {
        await tx`INSERT INTO media.uploads (id, user_id, raw_key, content_type, max_bytes, status, created_at, purpose)
          VALUES (${u.id}, ${u.userId}, ${u.rawKey}, ${u.contentType}, ${u.maxBytes}, 'pending', ${u.createdAt}, ${u.purpose ?? 'profile_photo'})`;
      },
      findForUser: async (id, userId) =>
        /** @type {any} */ (
          (
            await tx`SELECT ${COLUMNS} FROM media.uploads WHERE id = ${id} AND user_id = ${userId}`
          )[0]
        ) ?? null,
      find: async (id) =>
        /** @type {any} */ ((await tx`SELECT ${COLUMNS} FROM media.uploads WHERE id = ${id}`)[0]) ??
        null,
      findForUpdate: async (id) =>
        /** @type {any} */ (
          (await tx`SELECT ${COLUMNS} FROM media.uploads WHERE id = ${id} FOR UPDATE`)[0]
        ) ?? null,
      listForUser: async (userId) =>
        /** @type {any} */ (
          await tx`SELECT ${COLUMNS} FROM media.uploads WHERE user_id = ${userId} ORDER BY created_at`
        ),
      markUploaded: async (id, at) => {
        await tx`UPDATE media.uploads SET status = 'uploaded', confirmed_at = ${at} WHERE id = ${id}`;
      },
      startProcessing: async (id, photoKey) => {
        const [row] =
          await tx`UPDATE media.uploads SET status = 'processing', photo_key = coalesce(photo_key, ${photoKey})
            WHERE id = ${id} RETURNING photo_key`;
        return /** @type {any} */ (row).photoKey;
      },
      setFaceCount: async (id, count) => {
        await tx`UPDATE media.uploads SET face_count = ${count} WHERE id = ${id}`;
      },
      markInReview: async (id) => {
        await tx`UPDATE media.uploads SET status = 'in_review', processed_at = now() WHERE id = ${id}`;
      },
      listInReview: async (afterId, limit) =>
        /** @type {any} */ (
          await tx`SELECT id, user_id, processed_at AS flagged_at FROM media.uploads
            WHERE status = 'in_review' AND (${afterId}::uuid IS NULL OR id > ${afterId}::uuid)
            ORDER BY id LIMIT ${limit}`
        ),
      countInReviewBefore: async (flaggedBefore) =>
        Number(
          (
            await tx`SELECT count(*)::int AS n FROM media.uploads
              WHERE status = 'in_review' AND processed_at < ${flaggedBefore}`
          )[0]?.n ?? 0,
        ),
      markApproved: async (id, at) => {
        await tx`UPDATE media.uploads SET status = 'approved', photo_id = id, processed_at = ${at} WHERE id = ${id}`;
      },
      markRejected: async (id, reason, at) => {
        await tx`UPDATE media.uploads SET status = 'rejected', photo_id = id, error_code = ${reason}, processed_at = ${at}
          WHERE id = ${id}`;
      },
      remove: async (id) => {
        await tx`DELETE FROM media.uploads WHERE id = ${id}`;
      },
      // Phase 15B (ADR 0040): profile photos and club proofs are the user's own; post images
      // and club logos belong to a club, and clubs releases them on its own schedule. Phase 23
      // follow-up: event covers and organiser documents are the user's own too.
      removeForUser: async (userId) =>
        (
          await tx`DELETE FROM media.uploads WHERE user_id = ${userId}
            AND purpose IN ('profile_photo', 'club_proof', 'event_cover', 'event_organiser_doc')`
        ).count,
      purgeFinished: async (olderThan, limit) =>
        /** @type {any} */ (
          await tx`DELETE FROM media.uploads WHERE id IN (
              SELECT id FROM media.uploads
              WHERE (status IN ('rejected', 'expired', 'pending')
                  -- A private document confirmed but never taken by its module (Phase 23).
                  OR (status = 'uploaded' AND purpose IN ('club_proof', 'event_organiser_doc')))
                AND created_at < ${olderThan}
              ORDER BY created_at LIMIT ${limit})
            RETURNING id, photo_key, purpose`
        ),
    },
  };
}
