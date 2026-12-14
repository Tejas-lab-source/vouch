// @ts-check
import { reconcileClubCounters } from './reconcile.js';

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
      /** Phase 26: the safety net for the counter triggers. */
      reconcileCounters: () => reconcileClubCounters(tx),
      /**
       * Phase 26: a slug within a college, my campus first, then college-wide, then any campus.
       * @param {string} collegeId @param {string | null} campusId @param {string} slug
       */
      bySlug: async (collegeId, campusId, slug) =>
        one(
          await tx`SELECT * FROM clubs.clubs WHERE college_id = ${collegeId} AND slug = ${slug}
            ORDER BY (campus_id IS NOT DISTINCT FROM ${campusId}::uuid) DESC,
              (campus_id IS NULL) DESC, created_at
            LIMIT 1`,
        ),
      /**
       * Phase 26: the directory of a college (unclaimed and active, never suspended or disabled).
       * @param {{ collegeId: string, campusId: string | null, q: string | null, category: string | null, recruiting: boolean | null, sort: 'popular' | 'active' | 'new', offset: number, limit: number }} q
       */
      directory: async (q) => {
        const order =
          q.sort === 'new'
            ? tx`c.created_at DESC, c.id DESC`
            : q.sort === 'active'
              ? tx`c.post_count DESC, c.name_normalised, c.id`
              : tx`c.follower_count DESC, c.name_normalised, c.id`;
        return /** @type {any[]} */ (
          await tx`SELECT c.* FROM clubs.clubs c
            WHERE c.college_id = ${q.collegeId} AND c.status IN ('active', 'unclaimed')
              AND c.disabled_at IS NULL AND NOT c.official
              AND (${q.campusId}::uuid IS NULL OR c.campus_id IS NULL OR c.campus_id = ${q.campusId}::uuid)
              AND (${q.q}::text IS NULL OR c.name_normalised LIKE '%' || ${q.q} || '%')
              AND (${q.category}::text IS NULL OR c.category = ${q.category})
              AND (${q.recruiting}::boolean IS NULL OR c.recruiting = ${q.recruiting})
            ORDER BY ${order} OFFSET ${q.offset} LIMIT ${q.limit}`
        );
      },
      /** Phase 26: page details (club admins). @param {string} id @param {any} f */
      updatePage: async (id, f) => {
        const has = (/** @type {string} */ k) => Object.prototype.hasOwnProperty.call(f, k);
        await tx`UPDATE clubs.clubs SET
            about = CASE WHEN ${has('about')} THEN ${f.about ?? ''} ELSE about END,
            recruiting = CASE WHEN ${has('recruiting')} THEN ${f.recruiting ?? false} ELSE recruiting END,
            how_to_join = CASE WHEN ${has('howToJoin')} THEN ${f.howToJoin ?? null} ELSE how_to_join END,
            founded_year = CASE WHEN ${has('foundedYear')} THEN ${f.foundedYear ?? null}::int ELSE founded_year END,
            instagram_url = CASE WHEN ${has('instagramUrl')} THEN ${f.instagramUrl ?? null} ELSE instagram_url END,
            website_url = CASE WHEN ${has('websiteUrl')} THEN ${f.websiteUrl ?? null} ELSE website_url END,
            faculty_name = CASE WHEN ${has('facultyName')} THEN ${f.facultyName ?? null} ELSE faculty_name END,
            faculty_dept = CASE WHEN ${has('facultyDepartment')} THEN ${f.facultyDepartment ?? null} ELSE faculty_dept END,
            faculty_verified = CASE WHEN ${has('facultyName') || has('facultyDepartment')} THEN false
              ELSE faculty_verified END,
            updated_at = ${f.at}
          WHERE id = ${id}`;
      },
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
      /** @param {{ statuses: string[], q: string | null, after: string | null, limit: number, noCampus?: boolean, collegeId?: string | null }} q */
      list: async ({ statuses, q, after, limit, noCampus = false, collegeId = null }) =>
        /** @type {any[]} */ (
          await tx`SELECT c.*, (SELECT count(*)::int FROM clubs.grants g
                WHERE g.club_id = c.id AND g.ended_at IS NULL) AS active_posters,
              k.name AS campus_name
            FROM clubs.clubs c
            LEFT JOIN platform.campuses_v k ON k.id = c.campus_id
            WHERE c.status = ANY(${statuses})
              AND (NOT ${noCampus} OR (c.campus_id IS NULL AND c.college_id IS NOT NULL))
              AND (${collegeId}::uuid IS NULL OR c.college_id = ${collegeId}::uuid)
              AND (${q}::text IS NULL OR c.name_normalised LIKE '%' || ${q} || '%')
              AND (${after}::text IS NULL OR c.name_normalised > ${after})
            ORDER BY c.name_normalised LIMIT ${limit}`
        ),
      /** @param {any} c */
      insert: async (c) => {
        await tx`INSERT INTO clubs.clubs (id, college_id, name, name_normalised, category,
            legacy_category, about, instagram_url, website_url, logo_upload_id, created_at, updated_at,
            status, campus_id)
          VALUES (${c.id}, ${c.collegeId}, ${c.name}, ${c.nameNormalised}, ${c.category},
            ${c.legacyCategory ?? null}, ${c.about},
            ${c.instagramUrl ?? null}, ${c.websiteUrl ?? null}, ${c.logoUploadId ?? null}, ${c.at}, ${c.at},
            ${c.status ?? 'active'}, ${c.campusId ?? null})`;
      },
      /** Phase 26: a campus of the club's college. @param {string} id @param {string} campusId @param {Date} at */
      setCampus: async (id, campusId, at) =>
        (
          await tx`UPDATE clubs.clubs c SET campus_id = ${campusId}, updated_at = ${at}
            WHERE c.id = ${id} AND EXISTS (SELECT 1 FROM platform.campuses_v k
              WHERE k.id = ${campusId} AND k.college_id = c.college_id)`
        ).count === 1,
      /** Phase 26: an unclaimed club becomes active (its claim was approved). @param {string} id @param {Date} at */
      activate: async (id, at) =>
        (
          await tx`UPDATE clubs.clubs SET status = 'active', updated_at = ${at}
            WHERE id = ${id} AND status = 'unclaimed'`
        ).count === 1,
      /** Phase 26: staff checked the faculty coordinator. @param {string} id @param {boolean} verified @param {Date} at */
      setFacultyVerified: async (id, verified, at) =>
        (
          await tx`UPDATE clubs.clubs SET faculty_verified = ${verified}, updated_at = ${at}
            WHERE id = ${id} AND (NOT ${verified} OR faculty_name IS NOT NULL)`
        ).count === 1,
      /** Phase 26: campuses for the staff "Assign campus" form. */
      campuses: async () =>
        /** @type {any[]} */ (
          await tx`SELECT k.id, k.name AS campus_name, c.name AS college_name
            FROM platform.campuses_v k JOIN platform.colleges_v c ON c.id = k.college_id
            ORDER BY c.name, k.name LIMIT 2000`
        ),
      /** Phase 26: a campus and its college. @param {string} id */
      campus: async (id) =>
        one(await tx`SELECT id, name, college_id FROM platform.campuses_v WHERE id = ${id}`),
      /** @param {string} id */
      campusName: async (id) =>
        /** @type {any[]} */ (await tx`SELECT name FROM platform.campuses_v WHERE id = ${id}`)[0]
          ?.name ?? null,
      /** @param {string} id @param {any} f */
      update: async (id, f) => {
        await tx`UPDATE clubs.clubs SET
            name = COALESCE(${f.name ?? null}, name),
            name_normalised = COALESCE(${f.nameNormalised ?? null}, name_normalised),
            category = COALESCE(${f.category ?? null}, category),
            legacy_category = CASE WHEN ${f.category !== undefined} THEN ${f.legacyCategory ?? null}
              ELSE legacy_category END,
            about = COALESCE(${f.about ?? null}, about),
            instagram_url = CASE WHEN ${f.instagramUrl !== undefined} THEN ${f.instagramUrl ?? null} ELSE instagram_url END,
            website_url = CASE WHEN ${f.websiteUrl !== undefined} THEN ${f.websiteUrl ?? null} ELSE website_url END,
            updated_at = ${f.at}
          WHERE id = ${id}`;
      },
      /**
       * Suspend a club (Phase 15B "hide"), or lift it: back to active when it has an active
       * admin, otherwise unclaimed (Phase 26).
       * @param {string} id @param {{ hidden: boolean, reason: string | null, at: Date }} v
       */
      setHidden: async (id, { hidden, reason, at }) => {
        await tx`UPDATE clubs.clubs SET status = CASE WHEN ${hidden} THEN 'suspended'
              WHEN official OR EXISTS (SELECT 1 FROM clubs.grants g WHERE g.club_id = clubs.clubs.id
                AND g.ended_at IS NULL AND g.role = 'admin') THEN 'active'
              ELSE 'unclaimed' END,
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
      /**
       * Phase 26 follow-up: the shown logo or cover (null removes it); a waiting one is cleared.
       * @param {string} id @param {'logo' | 'cover'} kind
       * @param {{ uploadId: string, key400: string, key1080: string } | null} image
       */
      setImage: async (id, kind, image) => {
        const [uploadId, key400, key1080] = image
          ? [image.uploadId, image.key400, image.key1080]
          : [null, null, null];
        if (kind === 'logo') {
          await tx`UPDATE clubs.clubs SET logo_upload_id = ${uploadId}, logo_key400 = ${key400},
              logo_key1080 = ${key1080}, pending_logo_upload_id = NULL WHERE id = ${id}`;
        } else {
          await tx`UPDATE clubs.clubs SET cover_upload_id = ${uploadId}, cover_key400 = ${key400},
              cover_key1080 = ${key1080}, pending_cover_upload_id = NULL WHERE id = ${id}`;
        }
      },
      /**
       * Phase 26 follow-up: an image waiting for the photo check (null: none waits).
       * @param {string} id @param {'logo' | 'cover'} kind @param {string | null} uploadId
       */
      setPending: async (id, kind, uploadId) => {
        if (kind === 'logo') {
          await tx`UPDATE clubs.clubs SET pending_logo_upload_id = ${uploadId} WHERE id = ${id}`;
        } else {
          await tx`UPDATE clubs.clubs SET pending_cover_upload_id = ${uploadId} WHERE id = ${id}`;
        }
      },
      /**
       * Phase 26 follow-up: the clubs (locked) waiting for this image.
       * @param {'logo' | 'cover'} kind @param {string} uploadId
       */
      waitingFor: async (kind, uploadId) =>
        /** @type {any[]} */ (
          kind === 'logo'
            ? await tx`SELECT * FROM clubs.clubs WHERE pending_logo_upload_id = ${uploadId}
                ORDER BY id FOR UPDATE`
            : await tx`SELECT * FROM clubs.clubs WHERE pending_cover_upload_id = ${uploadId}
                ORDER BY id FOR UPDATE`
        ),
    },

    requests: {
      /** @param {any} r */
      insert: async (r) =>
        (
          await tx`INSERT INTO clubs.access_requests (id, user_id, college_id, kind, club_id,
              proposed_name, proposed_category, proposed_about, proposed_logo_upload_id, role_in_club,
              club_link, coordinator_enc, proof_key, guidelines_version, created_at, note)
            VALUES (${r.id}, ${r.userId}, ${r.collegeId}, ${r.kind}, ${r.clubId ?? null},
              ${r.proposedName ?? null}, ${r.proposedCategory ?? null}, ${r.proposedAbout ?? null},
              ${r.proposedLogoUploadId ?? null}, ${r.roleInClub}, ${r.clubLink ?? null},
              ${r.coordinatorEnc ?? null}, ${r.proofKey ?? null}, ${r.guidelinesVersion}, ${r.at},
              ${r.note ?? null})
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
      /**
       * Phase 26: rejects the other open claims on a club once one is approved.
       * @param {string} clubId @param {string} keepId @param {{ reason: string, by: string, at: Date, purgeAfter: Date }} d
       */
      rejectOtherClaims: async (clubId, keepId, d) =>
        /** @type {any[]} */ (
          await tx`UPDATE clubs.access_requests SET status = 'rejected', decision_reason = ${d.reason},
              decided_by = ${d.by}, decided_at = ${d.at}, purge_evidence_after = ${d.purgeAfter}
            WHERE club_id = ${clubId} AND kind = 'claim' AND status = 'pending' AND id <> ${keepId}
            RETURNING id, user_id`
        ),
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
              AND (proof_key IS NOT NULL OR coordinator_enc IS NOT NULL OR note IS NOT NULL)
            LIMIT ${limit}`
        ),
      /** @param {readonly string[]} ids */
      dropEvidence: async (ids) => {
        if (ids.length === 0) return;
        await tx`UPDATE clubs.access_requests SET proof_key = NULL, coordinator_enc = NULL, note = NULL
          WHERE id = ANY(${ids})`;
      },
      /** @param {string} userId */
      eraseUser: async (userId) => {
        // Requests behind a grant stay (the grant's record), without their evidence.
        const kept = /** @type {any[]} */ (
          await tx`UPDATE clubs.access_requests r SET proof_key = NULL, coordinator_enc = NULL,
              note = NULL
            FROM clubs.access_requests prev
            WHERE r.id = prev.id AND r.user_id = ${userId}
              AND (prev.proof_key IS NOT NULL OR prev.coordinator_enc IS NOT NULL
                OR prev.note IS NOT NULL)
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

    /** Phase 26: handovers of a club from one admin to one of its editors (staff decide). */
    handovers: {
      /** @param {{ id: string, clubId: string, fromUserId: string, toUserId: string, outgoing: 'editor' | 'leave', at: Date }} h */
      insert: async (h) =>
        (
          await tx`INSERT INTO clubs.handovers (id, club_id, from_user_id, to_user_id, outgoing, created_at)
            VALUES (${h.id}, ${h.clubId}, ${h.fromUserId}, ${h.toUserId}, ${h.outgoing}, ${h.at})
            ON CONFLICT DO NOTHING`
        ).count === 1,
      /** @param {string} id */
      find: async (id) => one(await tx`SELECT * FROM clubs.handovers WHERE id = ${id}`),
      /** @param {string} id */
      findForUpdate: async (id) =>
        one(await tx`SELECT * FROM clubs.handovers WHERE id = ${id} FOR UPDATE`),
      /** @param {string} clubId */
      openOf: async (clubId) =>
        one(
          await tx`SELECT * FROM clubs.handovers WHERE club_id = ${clubId} AND status = 'pending'`,
        ),
      /** @param {{ status: string, after: { at: Date, id: string } | null, limit: number }} q */
      list: async ({ status, after, limit }) =>
        /** @type {any[]} */ (
          await tx`SELECT h.*, c.name AS club_name FROM clubs.handovers h
            JOIN clubs.clubs c ON c.id = h.club_id
            WHERE h.status = ${status}
              AND (${after?.at ?? null}::timestamptz IS NULL OR (h.created_at, h.id) > (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
            ORDER BY h.created_at, h.id LIMIT ${limit}`
        ),
      /** @param {string} id @param {{ status: string, reason: string | null, by: string | null, at: Date }} d */
      decide: async (id, d) =>
        (
          await tx`UPDATE clubs.handovers SET status = ${d.status}, decision_reason = ${d.reason},
              decided_by = ${d.by}, decided_at = ${d.at}
            WHERE id = ${id} AND status = 'pending'`
        ).count === 1,
      /** Cancels the open handovers a member is part of (they left or lost access). @param {string} clubId @param {string} userId @param {Date} at */
      cancelFor: async (clubId, userId, at) =>
        (
          await tx`UPDATE clubs.handovers SET status = 'cancelled', decided_at = ${at}
            WHERE club_id = ${clubId} AND status = 'pending'
              AND (from_user_id = ${userId} OR to_user_id = ${userId})`
        ).count,
      /** @param {string} userId */
      erase: async (userId) => {
        await tx`DELETE FROM clubs.handovers WHERE from_user_id = ${userId} OR to_user_id = ${userId}`;
      },
    },

    grants: {
      /** Phase 26: a member's role changes (handover). @param {string} grantId @param {'admin' | 'editor'} role */
      setRole: async (grantId, role) =>
        (
          await tx`UPDATE clubs.grants SET role = ${role} WHERE id = ${grantId} AND ended_at IS NULL`
        ).count === 1,
      /** @param {any} g */
      insert: async (g) => {
        await tx`INSERT INTO clubs.grants (id, user_id, club_id, request_id, starts_at, expires_at,
            role, title)
          VALUES (${g.id}, ${g.userId}, ${g.clubId}, ${g.requestId}, ${g.startsAt}, ${g.expiresAt},
            ${g.role ?? 'admin'}, ${g.title ?? null})`;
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
      /** Phase 26: a club's members (active grants), admins first. @param {string} clubId */
      membersOf: async (clubId) =>
        /** @type {any[]} */ (
          await tx`SELECT * FROM clubs.grants WHERE club_id = ${clubId} AND ended_at IS NULL
            ORDER BY (role = 'admin') DESC, starts_at, id`
        ),
      /** Phase 26: active admins of a club. @param {string} clubId */
      adminCount: async (clubId) =>
        Number(
          one(
            await tx`SELECT count(*)::int AS n FROM clubs.grants
              WHERE club_id = ${clubId} AND ended_at IS NULL AND role = 'admin'`,
          )?.n ?? 0,
        ),
    },

    invites: {
      /** @param {any} i */
      insert: async (i) => {
        await tx`INSERT INTO clubs.member_invites (id, club_id, code_hash, title, created_by,
            created_at, expires_at)
          VALUES (${i.id}, ${i.clubId}, ${i.codeHash}, ${i.title ?? null}, ${i.createdBy}, ${i.at},
            ${i.expiresAt})`;
      },
      /** Open (unused, not cancelled, not expired). @param {string} clubId @param {Date} now */
      openOf: async (clubId, now) =>
        /** @type {any[]} */ (
          await tx`SELECT * FROM clubs.member_invites WHERE club_id = ${clubId}
            AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ${now}
            ORDER BY created_at`
        ),
      /** @param {string} codeHash */
      byHash: async (codeHash) =>
        one(await tx`SELECT * FROM clubs.member_invites WHERE code_hash = ${codeHash}`),
      /** @param {string} codeHash */
      byHashForUpdate: async (codeHash) =>
        one(await tx`SELECT * FROM clubs.member_invites WHERE code_hash = ${codeHash} FOR UPDATE`),
      /** @param {string} id @param {string} userId @param {Date} at */
      use: async (id, userId, at) => {
        await tx`UPDATE clubs.member_invites SET used_by = ${userId}, used_at = ${at} WHERE id = ${id}`;
      },
      /** @param {string} clubId @param {string} id @param {Date} at */
      revoke: async (clubId, id, at) =>
        (
          await tx`UPDATE clubs.member_invites SET revoked_at = ${at} WHERE id = ${id}
            AND club_id = ${clubId} AND used_at IS NULL AND revoked_at IS NULL`
        ).count === 1,
      /** @param {string} userId */
      /** Account erasure: invites the person made or used go with them. @param {string} userId */
      erase: async (userId) => {
        await tx`DELETE FROM clubs.member_invites WHERE used_by = ${userId} OR created_by = ${userId}`;
      },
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
      /** @param {{ uploadId: string, purpose: string, status: string, key400?: string | null, key1080?: string | null, meta?: any, at: Date }} i */
      record: async (i) => {
        await tx`INSERT INTO clubs.approved_images (upload_id, purpose, status, key400, key1080, meta, at)
          VALUES (${i.uploadId}, ${i.purpose}, ${i.status}, ${i.key400 ?? null}, ${i.key1080 ?? null},
            ${i.meta ? tx.json(i.meta) : null}, ${i.at})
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
      /** Phase 26 follow-up: a club shows or waits for this image, or a request names it. */
      pageImageInUse: async (/** @type {string} */ uploadId) =>
        (
          await tx`SELECT 1 FROM clubs.clubs c
            WHERE ${uploadId}::uuid IN (c.logo_upload_id, c.cover_upload_id,
              c.pending_logo_upload_id, c.pending_cover_upload_id)
            UNION ALL SELECT 1 FROM clubs.access_requests r WHERE r.proposed_logo_upload_id = ${uploadId}
            LIMIT 1`
        ).length > 0,
      /**
       * Phase 26 follow-up: logos and covers recorded before `before` that no club shows or
       * waits for and no club request names (replaced, refused or never used).
       * @param {Date} before @param {number} limit
       */
      unusedPageImages: async (before, limit) =>
        /** @type {any[]} */ (
          await tx`SELECT i.upload_id, i.purpose, i.status, i.key400, i.key1080
            FROM clubs.approved_images i
            WHERE i.purpose IN ('club_logo', 'club_cover') AND i.at < ${before}
              AND NOT EXISTS (SELECT 1 FROM clubs.clubs c
                WHERE i.upload_id IN (c.logo_upload_id, c.cover_upload_id,
                  c.pending_logo_upload_id, c.pending_cover_upload_id))
              AND NOT EXISTS (SELECT 1 FROM clubs.access_requests r
                WHERE r.proposed_logo_upload_id = i.upload_id)
            ORDER BY i.at LIMIT ${limit}`
        ),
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

    // --- Stage 2: posts (ADR 0044) ------------------------------------------------------------
    posts: {
      /** @param {any} p */
      insert: async (p) => {
        await tx`INSERT INTO clubs.posts (id, club_id, college_id, category, author_user_id,
            author_staff_id, kind, body, links, event_title, starts_at, ends_at, venue, city,
            registration_url, audience, status, review_reasons, published_at, created_at, updated_at,
            announcement)
          VALUES (${p.id}, ${p.clubId}, ${p.collegeId}, ${p.category}, ${p.authorUserId ?? null},
            ${p.authorStaffId ?? null}, ${p.kind}, ${p.body}, ${tx.json(p.links)},
            ${p.eventTitle ?? null}, ${p.startsAt ?? null}, ${p.endsAt ?? null}, ${p.venue ?? null},
            ${p.city ?? null}, ${p.registrationUrl ?? null}, ${p.audience}, ${p.status},
            ${p.reviewReasons}, ${p.publishedAt ?? null}, ${p.at}, ${p.at}, ${p.announcement ?? false})`;
      },
      /** @param {string} id */
      find: async (id) => one(await tx`SELECT * FROM clubs.posts WHERE id = ${id}`),
      /** @param {string} id */
      findForUpdate: async (id) =>
        one(await tx`SELECT * FROM clubs.posts WHERE id = ${id} FOR UPDATE`),
      /** @param {readonly string[]} ids */
      byIds: async (ids) =>
        ids.length === 0
          ? []
          : /** @type {any[]} */ (await tx`SELECT * FROM clubs.posts WHERE id = ANY(${ids})`),
      /** @param {string} id @param {Record<string, unknown>} fields  camelCase column values */
      update: async (id, fields) =>
        one(
          await tx`UPDATE clubs.posts SET ${tx(
            Object.fromEntries(
              Object.entries(fields).map(([k, v]) => [
                k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`),
                k === 'links' ? tx.json(/** @type {any} */ (v)) : v,
              ]),
            ),
          )} WHERE id = ${id} RETURNING *`,
        ),
      /** Posts of a club created since `since` (the daily limit counts deleted ones too). @param {string} clubId @param {Date} since */
      createdSince: async (clubId, since) =>
        Number(
          one(
            await tx`SELECT count(*)::int AS n FROM clubs.posts
              WHERE club_id = ${clubId} AND author_user_id IS NOT NULL AND created_at > ${since}`,
          )?.n ?? 0,
        ),
      /** How many of this poster's posts for the club were ever published. @param {string} userId @param {string} clubId */
      publishedBy: async (userId, clubId) =>
        Number(
          one(
            await tx`SELECT count(*)::int AS n FROM clubs.posts WHERE author_user_id = ${userId}
              AND club_id = ${clubId} AND published_at IS NOT NULL`,
          )?.n ?? 0,
        ),
      /** @param {{ clubIds: readonly string[], after: { at: Date, id: string } | null, limit: number }} q */
      ofClubs: async ({ clubIds, after, limit }) =>
        clubIds.length === 0
          ? []
          : /** @type {any[]} */ (
              await tx`SELECT * FROM clubs.posts WHERE club_id = ANY(${clubIds})
                AND deleted_at IS NULL
                AND (${after?.at ?? null}::timestamptz IS NULL
                  OR (created_at, id) < (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
                ORDER BY created_at DESC, id DESC LIMIT ${limit}`
            ),
      /** @param {{ after: { at: Date, id: string } | null, limit: number }} q */
      inReview: async ({ after, limit }) =>
        /** @type {any[]} */ (
          await tx`SELECT * FROM clubs.posts WHERE status = 'in_review' AND deleted_at IS NULL
            AND (${after?.at ?? null}::timestamptz IS NULL
              OR (created_at, id) > (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
            ORDER BY created_at, id LIMIT ${limit}`
        ),
      /** @param {{ clubId: string | null, status: string | null, deleted: boolean, after: { at: Date, id: string } | null, limit: number }} q */
      list: async ({ clubId, status, deleted, after, limit }) =>
        /** @type {any[]} */ (
          await tx`SELECT * FROM clubs.posts
            WHERE (${clubId}::uuid IS NULL OR club_id = ${clubId}::uuid)
              AND (${status}::text IS NULL OR status = ${status}::text)
              AND ((deleted_at IS NOT NULL) = ${deleted})
              AND (${after?.at ?? null}::timestamptz IS NULL
                OR (created_at, id) < (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
            ORDER BY created_at DESC, id DESC LIMIT ${limit}`
        ),
      /** Posts waiting for these uploads' checks. @param {string} uploadId */
      waitingFor: async (uploadId) =>
        /** @type {any[]} */ (
          await tx`SELECT p.* FROM clubs.posts p JOIN clubs.post_images i ON i.post_id = p.id
            WHERE i.upload_id = ${uploadId}`
        ),
      /** Deleted posts past their retention. @param {Date} now @param {number} limit */
      purgeDue: async (now, limit) =>
        /** @type {any[]} */ (
          await tx`SELECT id, author_user_id FROM clubs.posts WHERE purge_after <= ${now}
            ORDER BY purge_after LIMIT ${limit}`
        ),
      /** @param {string} id */
      remove: async (id) => {
        await tx`DELETE FROM clubs.posts WHERE id = ${id}`;
      },
      /** Every post a user wrote (lawful requests). @param {string} userId */
      byAuthor: async (userId) =>
        /** @type {any[]} */ (
          await tx`SELECT * FROM clubs.posts WHERE author_user_id = ${userId} ORDER BY created_at`
        ),
      /** Erases the link between a deleted account and its posts (ADR 0044). @param {string} userId @param {string} erased */
      eraseAuthor: async (userId, erased) => {
        await tx`UPDATE clubs.posts SET author_user_id = ${erased} WHERE author_user_id = ${userId}`;
        await tx`UPDATE clubs.post_edits SET editor_user_id = ${erased}
          WHERE editor_user_id = ${userId}`;
      },
    },

    // Staff feed pins (kind 'feed'). Phase 26 adds club-page pins (kind 'club') to the same table.
    pins: {
      /** @param {string} postId */
      of: async (postId) =>
        one(await tx`SELECT * FROM clubs.pins WHERE post_id = ${postId} AND kind = 'feed'`),
      /** @param {readonly string[]} postIds */
      ofPosts: async (postIds) =>
        postIds.length === 0
          ? []
          : /** @type {any[]} */ (
              await tx`SELECT * FROM clubs.pins WHERE post_id = ANY(${postIds}) AND kind = 'feed'`
            ),
      /** Pins in one scope (null: everyone), locked so the limit holds. @param {string | null} collegeId */
      countIn: async (collegeId) => {
        await tx`SELECT pg_advisory_xact_lock(hashtextextended(${'clubs.pins:' + (collegeId ?? 'all')}, 0))`;
        return Number(
          one(
            await tx`SELECT count(*)::int AS n FROM clubs.pins
              WHERE kind = 'feed' AND scope_college_id IS NOT DISTINCT FROM ${collegeId}::uuid`,
          )?.n ?? 0,
        );
      },
      /** @param {{ postId: string, collegeId: string | null, by: string, at: Date }} p */
      put: async ({ postId, collegeId, by, at }) => {
        await tx`INSERT INTO clubs.pins (post_id, scope_college_id, pinned_by, pinned_at)
          VALUES (${postId}, ${collegeId}, ${by}, ${at})
          ON CONFLICT (post_id, kind) DO UPDATE SET scope_college_id = EXCLUDED.scope_college_id,
            pinned_by = EXCLUDED.pinned_by, pinned_at = EXCLUDED.pinned_at`;
      },
      /** @param {string} postId */
      remove: async (postId) =>
        (await tx`DELETE FROM clubs.pins WHERE post_id = ${postId} AND kind = 'feed'`).count === 1,
      /** Phase 26: the club-page pin of a club. @param {string} clubId */
      clubPinOf: async (clubId) =>
        one(await tx`SELECT * FROM clubs.pins WHERE kind = 'club' AND scope_club_id = ${clubId}`),
      /** Phase 26: one pin per club; a new one replaces it. @param {{ postId: string, clubId: string, by: string, at: Date }} p */
      putClub: async ({ postId, clubId, by, at }) => {
        await tx`DELETE FROM clubs.pins WHERE kind = 'club' AND scope_club_id = ${clubId}`;
        await tx`INSERT INTO clubs.pins (post_id, kind, scope_club_id, pinned_by, pinned_at)
          VALUES (${postId}, 'club', ${clubId}, ${by}, ${at})`;
      },
      /** @param {string} clubId @param {string} postId */
      removeClub: async (clubId, postId) =>
        (
          await tx`DELETE FROM clubs.pins WHERE kind = 'club' AND scope_club_id = ${clubId}
            AND post_id = ${postId}`
        ).count === 1,
    },

    postImages: {
      /** Uploads already used by another post. @param {readonly string[]} uploadIds @param {string} postId */
      usedElsewhere: async (uploadIds, postId) =>
        uploadIds.length === 0
          ? []
          : /** @type {any[]} */ (
              await tx`SELECT upload_id FROM clubs.post_images
                WHERE upload_id = ANY(${uploadIds}) AND post_id <> ${postId}`
            ),
      /** Serialises a post and the image consumer on these uploads (ADR 0044). @param {readonly string[]} uploadIds */
      lock: async (uploadIds) => {
        for (const id of [...uploadIds].sort()) {
          await tx`SELECT pg_advisory_xact_lock(hashtextextended(${'clubs.image:' + id}, 0))`;
        }
      },
      /** @param {string} postId @param {readonly { uploadId: string, status: string, key400?: string | null, key1080?: string | null, meta?: any }[]} images */
      replace: async (postId, images) => {
        await tx`DELETE FROM clubs.post_images WHERE post_id = ${postId}`;
        for (const [position, i] of images.entries()) {
          await tx`INSERT INTO clubs.post_images (post_id, position, upload_id, status, key400, key1080, meta)
            VALUES (${postId}, ${position}, ${i.uploadId}, ${i.status}, ${i.key400 ?? null},
              ${i.key1080 ?? null}, ${i.meta ? tx.json(i.meta) : null})`;
        }
      },
      /** @param {readonly string[]} postIds */
      ofPosts: async (postIds) =>
        postIds.length === 0
          ? []
          : /** @type {any[]} */ (
              await tx`SELECT * FROM clubs.post_images WHERE post_id = ANY(${postIds})
                ORDER BY post_id, position`
            ),
      /** @param {string} uploadId @param {{ status: string, key400: string | null, key1080: string | null, meta?: any }} r */
      resolve: async (uploadId, r) => {
        await tx`UPDATE clubs.post_images SET status = ${r.status}, key400 = ${r.key400},
          key1080 = ${r.key1080}, meta = ${r.meta ? tx.json(r.meta) : null}
          WHERE upload_id = ${uploadId}`;
      },
      /** @param {string} postId @param {readonly string[]} uploadIds @param {Date | null} at */
      setDisabled: async (postId, uploadIds, at) => {
        await tx`UPDATE clubs.post_images SET disabled_at = ${at}
          WHERE post_id = ${postId} AND upload_id = ANY(${uploadIds})`;
      },
    },

    edits: {
      /** @param {{ id: string, postId: string, editorUserId?: string | null, editorStaffId?: string | null, snapshot: any, at: Date }} e */
      append: async (e) => {
        await tx`INSERT INTO clubs.post_edits (id, post_id, editor_user_id, editor_staff_id, snapshot, at)
          VALUES (${e.id}, ${e.postId}, ${e.editorUserId ?? null}, ${e.editorStaffId ?? null},
            ${tx.json(e.snapshot)}, ${e.at})`;
      },
      /** @param {string} postId */
      ofPost: async (postId) =>
        /** @type {any[]} */ (
          await tx`SELECT * FROM clubs.post_edits WHERE post_id = ${postId} ORDER BY at, id LIMIT 200`
        ),
    },

    // --- Stage 3: the feed (ADR 0045) ----------------------------------------------------------
    feed: {
      /**
       * Pinned posts for me: global pins and my college's, each at most `perScope`.
       * @param {{ collegeId: string, userId: string, perScope: number }} q
       */
      pinned: async ({ collegeId, userId, perScope }) =>
        /** @type {any[]} */ (
          await tx`SELECT p.*, pin.scope_college_id, c.category AS club_category,
              c.legacy_category AS club_legacy_category FROM clubs.pins pin
            JOIN clubs.posts p ON p.id = pin.post_id
            JOIN clubs.clubs c ON c.id = p.club_id
            WHERE pin.kind = 'feed'
              AND (pin.scope_college_id IS NULL OR pin.scope_college_id = ${collegeId})
              AND p.status = 'published' AND p.disabled_at IS NULL AND p.hidden_at IS NULL
              AND p.deleted_at IS NULL AND (p.audience = 'all' OR p.college_id = ${collegeId})
              AND c.status = 'active' AND c.disabled_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM clubs.mutes m WHERE m.user_id = ${userId}
                AND m.club_id = p.club_id)
            ORDER BY pin.scope_college_id NULLS FIRST, pin.pinned_at DESC
            LIMIT ${perScope * 2}`
        ),
      /**
       * Upcoming events (not ended), soonest first, after the cursor.
       * @param {{ collegeId: string, userId: string, now: Date, category: string | null, legacyCategory?: string | null, collegeOnly: boolean, exclude: readonly string[], after: { at: Date, id: string } | null, limit: number }} q
       */
      events: async (q) =>
        /** @type {any[]} */ (
          await tx`SELECT p.* FROM clubs.posts p JOIN clubs.clubs c ON c.id = p.club_id
            WHERE p.kind = 'event' AND p.status = 'published' AND p.disabled_at IS NULL
              AND p.hidden_at IS NULL AND p.deleted_at IS NULL
              AND COALESCE(p.ends_at, p.starts_at) >= ${q.now}
              AND (p.audience = 'all' OR p.college_id = ${q.collegeId})
              AND (${!q.collegeOnly} OR p.college_id = ${q.collegeId} OR c.official)
              AND (${q.category}::text IS NULL OR p.category = ${q.category}::text)
              AND (${q.legacyCategory ?? null}::text IS NULL OR COALESCE(c.legacy_category,
                CASE c.category WHEN 'dance_music' THEN 'dance' WHEN 'entrepreneurship' THEN 'other'
                  ELSE c.category END) = ${q.legacyCategory ?? null}::text)
              AND c.status = 'active' AND c.disabled_at IS NULL
              AND NOT (p.id = ANY(${q.exclude}::uuid[]))
              AND NOT EXISTS (SELECT 1 FROM clubs.mutes m WHERE m.user_id = ${q.userId}
                AND m.club_id = p.club_id)
              AND (${q.after?.at ?? null}::timestamptz IS NULL
                OR (p.starts_at, p.id) > (${q.after?.at ?? null}::timestamptz, ${q.after?.id ?? null}::uuid))
            ORDER BY p.starts_at, p.id LIMIT ${q.limit}`
        ),
      /**
       * Updates, newest first, after the cursor.
       * @param {{ collegeId: string, userId: string, category: string | null, legacyCategory?: string | null, collegeOnly: boolean, exclude: readonly string[], after: { at: Date, id: string } | null, limit: number }} q
       */
      updates: async (q) =>
        /** @type {any[]} */ (
          await tx`SELECT p.* FROM clubs.posts p JOIN clubs.clubs c ON c.id = p.club_id
            WHERE p.kind = 'update' AND p.status = 'published' AND p.disabled_at IS NULL
              AND p.hidden_at IS NULL AND p.deleted_at IS NULL
              AND (p.audience = 'all' OR p.college_id = ${q.collegeId})
              AND (${!q.collegeOnly} OR p.college_id = ${q.collegeId} OR c.official)
              AND (${q.category}::text IS NULL OR p.category = ${q.category}::text)
              AND (${q.legacyCategory ?? null}::text IS NULL OR COALESCE(c.legacy_category,
                CASE c.category WHEN 'dance_music' THEN 'dance' WHEN 'entrepreneurship' THEN 'other'
                  ELSE c.category END) = ${q.legacyCategory ?? null}::text)
              AND c.status = 'active' AND c.disabled_at IS NULL
              AND NOT (p.id = ANY(${q.exclude}::uuid[]))
              AND NOT EXISTS (SELECT 1 FROM clubs.mutes m WHERE m.user_id = ${q.userId}
                AND m.club_id = p.club_id)
              AND (${q.after?.at ?? null}::timestamptz IS NULL
                OR (p.published_at, p.id) < (${q.after?.at ?? null}::timestamptz, ${q.after?.id ?? null}::uuid))
            ORDER BY p.published_at DESC, p.id DESC LIMIT ${q.limit}`
        ),
      /**
       * One club's posts: upcoming or past events, or updates.
       * @param {{ clubId: string, collegeId: string, when: 'upcoming' | 'past' | 'updates', now: Date, after: { at: Date, id: string } | null, limit: number }} q
       */
      ofClub: async (q) => {
        const visible = tx`p.club_id = ${q.clubId} AND p.status = 'published'
          AND p.disabled_at IS NULL AND p.hidden_at IS NULL AND p.deleted_at IS NULL
          AND (p.audience = 'all' OR p.college_id = ${q.collegeId})`;
        const at = q.after?.at ?? null;
        const id = q.after?.id ?? null;
        if (q.when === 'upcoming') {
          return /** @type {any[]} */ (
            await tx`SELECT p.* FROM clubs.posts p WHERE ${visible} AND p.kind = 'event'
              AND COALESCE(p.ends_at, p.starts_at) >= ${q.now}
              AND (${at}::timestamptz IS NULL OR (p.starts_at, p.id) > (${at}::timestamptz, ${id}::uuid))
              ORDER BY p.starts_at, p.id LIMIT ${q.limit}`
          );
        }
        if (q.when === 'past') {
          return /** @type {any[]} */ (
            await tx`SELECT p.* FROM clubs.posts p WHERE ${visible} AND p.kind = 'event'
              AND COALESCE(p.ends_at, p.starts_at) < ${q.now}
              AND (${at}::timestamptz IS NULL OR (p.starts_at, p.id) < (${at}::timestamptz, ${id}::uuid))
              ORDER BY p.starts_at DESC, p.id DESC LIMIT ${q.limit}`
          );
        }
        return /** @type {any[]} */ (
          await tx`SELECT p.* FROM clubs.posts p WHERE ${visible} AND p.kind = 'update'
            AND (${at}::timestamptz IS NULL OR (p.published_at, p.id) < (${at}::timestamptz, ${id}::uuid))
            ORDER BY p.published_at DESC, p.id DESC LIMIT ${q.limit}`
        );
      },
      /**
       * Phase 25 (ADR 0122): the club posts that can be ranked for me as of `asOf` — updates
       * published within `sinceDays`, and events not ended — newest first, at most `limit`.
       * @param {{ collegeId: string, userId: string, asOf: Date, since: Date, exclude: readonly string[], kind: 'event' | null, limit: number }} q
       */
      candidates: async (q) =>
        /** @type {any[]} */ (
          await tx`SELECT p.*, c.official AS club_official, c.demo AS club_demo FROM clubs.posts p
            JOIN clubs.clubs c ON c.id = p.club_id
            WHERE p.status = 'published' AND p.disabled_at IS NULL
              AND p.hidden_at IS NULL AND p.deleted_at IS NULL
              AND p.published_at <= ${q.asOf}
              AND (${q.kind}::text IS NULL OR p.kind = ${q.kind}::text)
              AND ((p.kind = 'update' AND p.published_at >= ${q.since})
                OR (p.kind = 'event' AND COALESCE(p.ends_at, p.starts_at) >= ${q.asOf}))
              AND (p.audience = 'all' OR p.college_id = ${q.collegeId})
              AND c.status = 'active' AND c.disabled_at IS NULL
              AND NOT (p.id = ANY(${q.exclude}::uuid[]))
              AND NOT EXISTS (SELECT 1 FROM clubs.mutes m WHERE m.user_id = ${q.userId}
                AND m.club_id = p.club_id)
            ORDER BY p.published_at DESC, p.id DESC LIMIT ${q.limit}`
        ),
      /**
       * Phase 25 (ADR 0124): clubs to suggest — active, not official, not demo, not muted or
       * followed by me; my college first, then the most recently active.
       * @param {{ collegeId: string, userId: string, limit: number }} q
       */
      suggestions: async (q) =>
        /** @type {any[]} */ (
          await tx`SELECT c.*, (SELECT max(p.published_at) FROM clubs.posts p
                WHERE p.club_id = c.id AND p.status = 'published' AND p.deleted_at IS NULL
                  AND p.hidden_at IS NULL AND p.disabled_at IS NULL) AS last_post_at
            FROM clubs.clubs c
            WHERE c.status = 'active' AND c.disabled_at IS NULL AND NOT c.official AND NOT c.demo
              AND c.college_id = ${q.collegeId}
              AND NOT EXISTS (SELECT 1 FROM clubs.mutes m WHERE m.user_id = ${q.userId}
                AND m.club_id = c.id)
              AND NOT EXISTS (SELECT 1 FROM clubs.follows f WHERE f.user_id = ${q.userId}
                AND f.club_id = c.id)
            ORDER BY last_post_at DESC NULLS LAST, c.name, c.id LIMIT ${q.limit}`
        ),
      /**
       * Phase 26: every published post of a club page, newest first.
       * @param {{ clubId: string, collegeId: string, exclude: string | null, after: { at: Date, id: string } | null, limit: number }} q
       */
      clubPosts: async (q) =>
        /** @type {any[]} */ (
          await tx`SELECT p.* FROM clubs.posts p WHERE p.club_id = ${q.clubId}
            AND p.status = 'published' AND p.disabled_at IS NULL AND p.hidden_at IS NULL
            AND p.deleted_at IS NULL AND (p.audience = 'all' OR p.college_id = ${q.collegeId})
            AND (${q.exclude}::uuid IS NULL OR p.id <> ${q.exclude}::uuid)
            AND (${q.after?.at ?? null}::timestamptz IS NULL
              OR (p.published_at, p.id) < (${q.after?.at ?? null}::timestamptz, ${q.after?.id ?? null}::uuid))
            ORDER BY p.published_at DESC, p.id DESC LIMIT ${q.limit}`
        ),
      /** The post ids in `postIds` that are pinned. @param {readonly string[]} postIds */
      pinnedOf: async (postIds) =>
        postIds.length === 0
          ? []
          : /** @type {any[]} */ (
              await tx`SELECT post_id FROM clubs.pins WHERE post_id = ANY(${postIds}) AND kind = 'feed'`
            ),
    },

    interests: {
      /** @param {string} postId @param {string} userId @param {Date} at */
      add: async (postId, userId, at) => {
        const added = await tx`INSERT INTO clubs.interests (post_id, user_id, created_at)
          VALUES (${postId}, ${userId}, ${at}) ON CONFLICT DO NOTHING`;
        if (added.count === 1) {
          await tx`UPDATE clubs.posts SET interest_count = interest_count + 1 WHERE id = ${postId}`;
        }
      },
      /** @param {string} postId @param {string} userId */
      remove: async (postId, userId) => {
        const removed =
          await tx`DELETE FROM clubs.interests WHERE post_id = ${postId} AND user_id = ${userId}`;
        if (removed.count === 1) {
          await tx`UPDATE clubs.posts SET interest_count = GREATEST(interest_count - 1, 0)
            WHERE id = ${postId}`;
        }
      },
      /** Which of these posts I marked. @param {string} userId @param {readonly string[]} postIds */
      mine: async (userId, postIds) =>
        postIds.length === 0
          ? []
          : /** @type {any[]} */ (
              await tx`SELECT post_id FROM clubs.interests
                WHERE user_id = ${userId} AND post_id = ANY(${postIds})`
            ),
      /**
       * My saved posts that are still visible, newest first: "Interested" marks and saves
       * (Phase 25, ADR 0128) together, each post once.
       * @param {{ userId: string, collegeId: string, after: { at: Date, id: string } | null, limit: number }} q
       */
      saved: async ({ userId, collegeId, after, limit }) =>
        /** @type {any[]} */ (
          await tx`WITH marks AS (
              SELECT post_id, max(created_at) AS saved_at FROM (
                SELECT post_id, created_at FROM clubs.interests WHERE user_id = ${userId}
                UNION ALL
                SELECT post_id, created_at FROM clubs.post_saves WHERE user_id = ${userId}
              ) m GROUP BY post_id)
            SELECT p.*, i.saved_at FROM marks i
            JOIN clubs.posts p ON p.id = i.post_id JOIN clubs.clubs c ON c.id = p.club_id
            WHERE p.status = 'published' AND p.disabled_at IS NULL
              AND p.hidden_at IS NULL AND p.deleted_at IS NULL
              AND (p.audience = 'all' OR p.college_id = ${collegeId})
              AND c.status = 'active' AND c.disabled_at IS NULL
              AND (${after?.at ?? null}::timestamptz IS NULL
                OR (i.saved_at, p.id) < (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
            ORDER BY i.saved_at DESC, p.id DESC LIMIT ${limit}`
        ),
      /** @param {string} userId */
      ofUser: async (userId) =>
        /** @type {any[]} */ (
          await tx`SELECT post_id, created_at FROM clubs.interests WHERE user_id = ${userId}
            ORDER BY created_at`
        ),
      /** @param {string} userId */
      erase: async (userId) => {
        const gone = /** @type {any[]} */ (
          await tx`DELETE FROM clubs.interests WHERE user_id = ${userId} RETURNING post_id`
        );
        for (const { postId } of gone) {
          await tx`UPDATE clubs.posts SET interest_count = GREATEST(interest_count - 1, 0)
            WHERE id = ${postId}`;
        }
      },
    },

    // --- Phase 25: likes, saves, follows (ADRs 0123, 0124, 0128) -----------------------------
    likes: {
      /** @param {string} postId @param {string} userId @param {Date} at */
      add: async (postId, userId, at) => {
        const added = await tx`INSERT INTO clubs.post_likes (post_id, user_id, created_at)
          VALUES (${postId}, ${userId}, ${at}) ON CONFLICT DO NOTHING`;
        if (added.count === 1) {
          await tx`UPDATE clubs.posts SET like_count = like_count + 1 WHERE id = ${postId}`;
        }
      },
      /** @param {string} postId @param {string} userId */
      remove: async (postId, userId) => {
        const removed =
          await tx`DELETE FROM clubs.post_likes WHERE post_id = ${postId} AND user_id = ${userId}`;
        if (removed.count === 1) {
          await tx`UPDATE clubs.posts SET like_count = GREATEST(like_count - 1, 0)
            WHERE id = ${postId}`;
        }
      },
      /** Which of these posts I liked. @param {string} userId @param {readonly string[]} postIds */
      mine: async (userId, postIds) =>
        postIds.length === 0
          ? []
          : /** @type {any[]} */ (
              await tx`SELECT post_id FROM clubs.post_likes
                WHERE user_id = ${userId} AND post_id = ANY(${postIds})`
            ),
      /** @param {string} userId */
      ofUser: async (userId) =>
        /** @type {any[]} */ (
          await tx`SELECT post_id, created_at FROM clubs.post_likes WHERE user_id = ${userId}
            ORDER BY created_at`
        ),
      /** @param {string} userId */
      erase: async (userId) => {
        const gone = /** @type {any[]} */ (
          await tx`DELETE FROM clubs.post_likes WHERE user_id = ${userId} RETURNING post_id`
        );
        for (const { postId } of gone) {
          await tx`UPDATE clubs.posts SET like_count = GREATEST(like_count - 1, 0)
            WHERE id = ${postId}`;
        }
      },
    },

    saves: {
      /** @param {string} postId @param {string} userId @param {Date} at */
      add: async (postId, userId, at) => {
        await tx`INSERT INTO clubs.post_saves (post_id, user_id, created_at)
          VALUES (${postId}, ${userId}, ${at}) ON CONFLICT DO NOTHING`;
      },
      /** @param {string} postId @param {string} userId */
      remove: async (postId, userId) => {
        await tx`DELETE FROM clubs.post_saves WHERE post_id = ${postId} AND user_id = ${userId}`;
      },
      /** @param {string} userId @param {readonly string[]} postIds */
      mine: async (userId, postIds) =>
        postIds.length === 0
          ? []
          : /** @type {any[]} */ (
              await tx`SELECT post_id FROM clubs.post_saves
                WHERE user_id = ${userId} AND post_id = ANY(${postIds})`
            ),
      /** @param {string} userId */
      ofUser: async (userId) =>
        /** @type {any[]} */ (
          await tx`SELECT post_id, created_at FROM clubs.post_saves WHERE user_id = ${userId}
            ORDER BY created_at`
        ),
      /** @param {string} userId */
      erase: async (userId) => {
        await tx`DELETE FROM clubs.post_saves WHERE user_id = ${userId}`;
      },
    },

    follows: {
      /** @param {string} userId @param {string} clubId @param {Date} at */
      add: async (userId, clubId, at) => {
        await tx`INSERT INTO clubs.follows (club_id, user_id, created_at)
          VALUES (${clubId}, ${userId}, ${at}) ON CONFLICT DO NOTHING`;
      },
      /** @param {string} userId @param {string} clubId */
      remove: async (userId, clubId) => {
        await tx`DELETE FROM clubs.follows WHERE club_id = ${clubId} AND user_id = ${userId}`;
      },
      /** @param {string} userId @param {string} clubId */
      has: async (userId, clubId) =>
        (await tx`SELECT 1 FROM clubs.follows WHERE club_id = ${clubId} AND user_id = ${userId}`)
          .length > 0,
      /** Phase 26: notifications on or off; false when I do not follow. @param {string} userId @param {string} clubId @param {boolean} notify */
      setNotify: async (userId, clubId, notify) =>
        (
          await tx`UPDATE clubs.follows SET notify = ${notify}
            WHERE club_id = ${clubId} AND user_id = ${userId}`
        ).count === 1,
      /** Phase 26: null when I do not follow. @param {string} userId @param {string} clubId */
      notifyOf: async (userId, clubId) =>
        one(
          await tx`SELECT notify FROM clubs.follows WHERE club_id = ${clubId} AND user_id = ${userId}`,
        )?.notify ?? null,
      /** Phase 26: followers with the bell on (up to `limit`, oldest follow first). @param {string} clubId @param {number} [limit] */
      notifyIds: async (clubId, limit = 5000) =>
        /** @type {string[]} */ (
          (
            await tx`SELECT user_id FROM clubs.follows WHERE club_id = ${clubId} AND notify
              ORDER BY created_at, user_id LIMIT ${limit}`
          ).map((/** @type {any} */ r) => r.userId)
        ),
      /** The ids of the clubs I follow. @param {string} userId */
      clubIdsOf: async (userId) =>
        /** @type {string[]} */ (
          (await tx`SELECT club_id FROM clubs.follows WHERE user_id = ${userId}`).map(
            (/** @type {any} */ r) => r.clubId,
          )
        ),
      /** @param {string} clubId */
      count: async (clubId) =>
        Number(
          (await tx`SELECT count(*)::int AS n FROM clubs.follows WHERE club_id = ${clubId}`)[0]
            ?.n ?? 0,
        ),
      /** My follows, newest first. @param {string} userId */
      ofUser: async (userId) =>
        /** @type {any[]} */ (
          await tx`SELECT club_id, created_at FROM clubs.follows WHERE user_id = ${userId}
            ORDER BY created_at DESC, club_id`
        ),
      /** @param {string} userId */
      erase: async (userId) => {
        await tx`DELETE FROM clubs.follows WHERE user_id = ${userId}`;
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
