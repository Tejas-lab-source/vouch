// @ts-check
import { logPiiAccess } from '../../../../platform/pii-crypto.js';

/**
 * Postgres implementation of the identity stores, bound to one transaction running as
 * `vouch_identity`. Column names come back camelCased (platform transform).
 * @param {import('postgres').TransactionSql} tx
 * @returns {import('../../ports.js').IdentityStores & { retention: ReturnType<typeof retentionQueries> }}
 */
export function createIdentityStores(tx) {
  /** @param {any} row */
  const user = (row) => row && { ...row, birthDate: toDate(row.birthDate) };
  return {
    campus: campusStores(tx),
    users: {
      findByEmailHmac: async (emailHmac) =>
        user((await tx`SELECT * FROM identity.users WHERE email_hmac = ${emailHmac}`)[0]) ?? null,
      findById: async (id) =>
        user((await tx`SELECT * FROM identity.users WHERE id = ${id}`)[0]) ?? null,
      findManyByIds: async (ids) =>
        ids.length === 0
          ? []
          : (await tx`SELECT * FROM identity.users WHERE id = ANY(${ids})`).map(user),
      findManyByPublicIds: async (publicIds) =>
        publicIds.length === 0
          ? []
          : (await tx`SELECT * FROM identity.users WHERE public_id = ANY(${publicIds})`).map(user),
      insert: async (u) => {
        await tx`INSERT INTO identity.users (id, public_id, college_id, email_hmac, status, birth_date, grad_year, created_at, updated_at, invite_code_id, verification_method, email_enc)
          VALUES (${u.id}, ${u.publicId}, ${u.collegeId}, ${u.emailHmac}, ${u.status}, ${u.birthDate}, ${u.gradYear}, ${u.createdAt}, ${u.createdAt}, ${u.inviteCodeId ?? null}, ${u.verificationMethod ?? 'college_email'}, ${u.emailEnc ?? null})`;
      },
      setGraduation: async (id, { gradYear, status, verifiedAt }) => {
        await tx`UPDATE identity.users SET grad_year = ${gradYear}, graduation_status = ${status},
          graduation_verified_at = COALESCE(${verifiedAt}, graduation_verified_at), updated_at = now()
          WHERE id = ${id}`;
      },
      // College-email accounts (and, Phase 30, face accounts whose student ID was approved)
      // whose reminder window has begun and that are not lapsed yet.
      graduationCandidates: async (now, rules, limit) => {
        const [month, day] = rules.date.split('-').map(Number);
        return (
          await tx`SELECT * FROM identity.users
            WHERE (verification_method = 'college_email'
                OR (verification_method = 'id_card' AND face_upgraded_at IS NOT NULL))
              AND status = 'active'
              AND grad_year IS NOT NULL AND graduation_status <> 'lapsed'
              AND (make_date(grad_year, ${month}, ${day})::timestamp AT TIME ZONE 'Asia/Kolkata')
                - make_interval(days => ${rules.reminderDays}) <= ${now}
            ORDER BY grad_year, id LIMIT ${limit}`
        ).map(user);
      },
      findByPhoneHmac: async (phoneHmac) =>
        user((await tx`SELECT * FROM identity.users WHERE phone_hmac = ${phoneHmac}`)[0]) ?? null,
      setPhone: async (id, { phoneHmac, phoneEnc, at }) => {
        await tx`UPDATE identity.users SET phone_hmac = ${phoneHmac}, phone_enc = ${phoneEnc},
          phone_verified_at = ${at}, updated_at = ${at} WHERE id = ${id}`;
      },
      setSecurityReverify: async (id, at) => {
        await tx`UPDATE identity.users SET security_reverify_at = ${at}, updated_at = ${at} WHERE id = ${id}`;
      },
      setEmailEnc: async (id, emailEnc) => {
        await tx`UPDATE identity.users SET email_enc = ${emailEnc} WHERE id = ${id} AND email_enc IS NULL`;
      },
      deletedBefore: async (cutoff, limit) =>
        (
          await tx`SELECT * FROM identity.users WHERE status = 'deleted' AND deleted_at < ${cutoff}
            ORDER BY deleted_at LIMIT ${limit}`
        ).map(user),
      markDeleted: async (id, at, retainUntil = null) => {
        // Phase 15A (ADR 0036): the encrypted contact data moves to retained_contacts for
        // LEGAL_RETENTION_DAYS (lawyer to confirm), read only for a lawful request.
        if (retainUntil) {
          await tx`INSERT INTO identity.retained_contacts (user_id, email_enc, phone_enc, deleted_at, purge_after)
            SELECT id, email_enc, phone_enc, ${at}, ${retainUntil} FROM identity.users
            WHERE id = ${id} AND (email_enc IS NOT NULL OR phone_enc IS NOT NULL)
            ON CONFLICT (user_id) DO NOTHING`;
        }
        // The email (and phone) HMAC moves to the list of deleted accounts, so the same email can
        // sign up again at once while a later ban can still block it (owner decision 2026-12-12).
        await tx`INSERT INTO identity.deleted_accounts (user_id, email_hmac, phone_hmac, deleted_at)
          SELECT id, email_hmac, phone_hmac, ${at} FROM identity.users
          WHERE id = ${id} AND email_hmac IS NOT NULL
          ON CONFLICT (user_id) DO NOTHING`;
        // Contact data goes from the account at deletion (ADR 0030).
        await tx`UPDATE identity.users SET status = 'deleted', deleted_at = ${at}, updated_at = ${at},
          email_hmac = NULL, email_enc = NULL, phone_enc = NULL, phone_hmac = NULL WHERE id = ${id}`;
        // Phase 26: a pending campus change is withdrawn.
        await tx`UPDATE identity.campus_change_requests SET status = 'cancelled', reviewed_at = ${at}
          WHERE user_id = ${id} AND status = 'pending'`;
      },
      setErasureDeferred: async (id, at) => {
        await tx`UPDATE identity.users SET erasure_deferred_at = ${at}, updated_at = now() WHERE id = ${id}`;
      },
      setStatus: async (id, status) => {
        await tx`UPDATE identity.users SET status = ${status}, updated_at = now() WHERE id = ${id}`;
      },
      // Phase 30 (ADR 0141, A3): a face account becomes a verified student. A corrected college
      // clears the campus (it belonged to the claimed college).
      confirmStudent: async (id, collegeId) => {
        await tx`UPDATE identity.users SET verification_method = 'id_card',
            face_upgraded_at = COALESCE(face_upgraded_at, now()),
            campus_id = CASE WHEN college_id = ${collegeId} THEN campus_id ELSE NULL END,
            college_id = ${collegeId}, updated_at = now()
          WHERE id = ${id} AND verification_method = 'face'`;
      },
    },
    sessions: {
      insert: async (s) => {
        await tx`INSERT INTO identity.auth_sessions (id, user_id, device_id, family_id, token_hash, created_at, expires_at)
          VALUES (${s.id}, ${s.userId}, ${s.deviceId}, ${s.familyId}, ${s.tokenHash}, ${s.createdAt}, ${s.expiresAt})`;
      },
      findByTokenHashForUpdate: async (tokenHash) =>
        /** @type {any} */ (
          (
            await tx`SELECT * FROM identity.auth_sessions WHERE token_hash = ${tokenHash} FOR UPDATE`
          )[0]
        ) ?? null,
      findById: async (id) =>
        /** @type {any} */ ((await tx`SELECT * FROM identity.auth_sessions WHERE id = ${id}`)[0]) ??
        null,
      findByIdForUpdate: async (id) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM identity.auth_sessions WHERE id = ${id} FOR UPDATE`)[0]
        ) ?? null,
      // An access token's session is live when it is not revoked, or when it was only rotated
      // (refresh) and its family still has a live session. Every revocation (logout, device
      // sign-out, ban, deletion, reuse, a sign-in elsewhere) revokes all live rows of the
      // family, user or device, and records why (ADR 0031).
      isLive: async (id, userId) =>
        (
          await tx`SELECT 1 FROM identity.auth_sessions s
            WHERE s.id = ${id} AND s.user_id = ${userId}
              AND (s.revoked_at IS NULL OR (s.replaced_by IS NOT NULL AND EXISTS (
                SELECT 1 FROM identity.auth_sessions f
                WHERE f.family_id = s.family_id AND f.revoked_at IS NULL)))`
        ).length === 1,
      liveness: async (id, userId) => {
        const row = (
          await tx`SELECT s.revoked_at IS NULL OR (s.replaced_by IS NOT NULL AND EXISTS (
                SELECT 1 FROM identity.auth_sessions f
                WHERE f.family_id = s.family_id AND f.revoked_at IS NULL)) AS live,
              (SELECT f.revoked_reason FROM identity.auth_sessions f
                WHERE f.family_id = s.family_id AND f.revoked_reason IS NOT NULL
                  AND f.revoked_reason <> 'rotated'
                ORDER BY f.revoked_at DESC LIMIT 1) AS reason
            FROM identity.auth_sessions s WHERE s.id = ${id} AND s.user_id = ${userId}`
        ).at(0);
        if (!row) return { live: false, reason: null };
        return { live: Boolean(row.live), reason: row.live ? null : (row.reason ?? null) };
      },
      markRotated: async (id, replacedBy, at) => {
        await tx`UPDATE identity.auth_sessions SET replaced_by = ${replacedBy}, revoked_at = ${at},
          revoked_reason = 'rotated' WHERE id = ${id}`;
      },
      revokeFamily: async (familyId, at, reason) =>
        familiesOf(
          await tx`UPDATE identity.auth_sessions SET revoked_at = ${at}, revoked_reason = ${reason}
            WHERE family_id = ${familyId} AND revoked_at IS NULL RETURNING family_id`,
        ),
      revokeAllForUser: async (userId, at, reason) =>
        familiesOf(
          await tx`UPDATE identity.auth_sessions SET revoked_at = ${at}, revoked_reason = ${reason}
            WHERE user_id = ${userId} AND revoked_at IS NULL RETURNING family_id`,
        ),
      revokeAllForDevice: async (deviceId, at, reason) =>
        familiesOf(
          await tx`UPDATE identity.auth_sessions SET revoked_at = ${at}, revoked_reason = ${reason}
            WHERE device_id = ${deviceId} AND revoked_at IS NULL RETURNING family_id`,
        ),
      // Single login (SESSIONS_MAX): keeps the new sign-in's family plus the user's `keep - 1`
      // most recent other live families, and revokes the rest.
      revokeOlderFamilies: async (userId, currentFamilyId, keep, at, reason) =>
        familiesOf(
          await tx`UPDATE identity.auth_sessions SET revoked_at = ${at}, revoked_reason = ${reason}
            WHERE user_id = ${userId} AND revoked_at IS NULL AND family_id <> ${currentFamilyId}
              AND family_id NOT IN (
                SELECT family_id FROM identity.auth_sessions
                WHERE user_id = ${userId} AND revoked_at IS NULL AND family_id <> ${currentFamilyId}
                GROUP BY family_id ORDER BY max(created_at) DESC, family_id DESC LIMIT ${keep - 1})
            RETURNING family_id`,
        ),
    },
    devices: {
      insert: async (d) => {
        await tx`INSERT INTO identity.devices (id, user_id, platform, app_version, created_at, last_seen_at, install_hash)
          VALUES (${d.id}, ${d.userId}, ${d.platform}, ${d.appVersion}, ${d.at}, ${d.at}, ${d.installHash ?? null})`;
      },
      findByInstall: async (userId, installHash) =>
        /** @type {any} */ (
          (
            await tx`SELECT * FROM identity.devices WHERE user_id = ${userId}
              AND install_hash = ${installHash} AND revoked_at IS NULL
              ORDER BY last_seen_at DESC LIMIT 1`
          )[0]
        ) ?? null,
      hasAny: async (userId) =>
        (await tx`SELECT 1 FROM identity.devices WHERE user_id = ${userId} LIMIT 1`).length > 0,
      listActive: async (userId) =>
        /** @type {any} */ (
          await tx`SELECT * FROM identity.devices WHERE user_id = ${userId} AND revoked_at IS NULL ORDER BY last_seen_at DESC LIMIT 50`
        ),
      findForUser: async (id, userId) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM identity.devices WHERE id = ${id} AND user_id = ${userId}`)[0]
        ) ?? null,
      revoke: async (id, at) => {
        await tx`UPDATE identity.devices SET revoked_at = ${at}, push_token = NULL WHERE id = ${id}`;
      },
      setPushToken: async (id, pushToken, platform, at) => {
        // A push token belongs to one device: clear it anywhere else first.
        await tx`UPDATE identity.devices SET push_token = NULL WHERE push_token = ${pushToken} AND id <> ${id}`;
        await tx`UPDATE identity.devices SET push_token = ${pushToken}, platform = ${platform}, last_seen_at = ${at} WHERE id = ${id}`;
      },
      touch: async (id, at) => {
        await tx`UPDATE identity.devices SET last_seen_at = ${at} WHERE id = ${id}`;
      },
      pushTokensOf: async (userId) =>
        (
          await tx`SELECT push_token FROM identity.devices
            WHERE user_id = ${userId} AND revoked_at IS NULL AND push_token IS NOT NULL
            ORDER BY last_seen_at DESC LIMIT 10`
        ).map((r) => /** @type {string} */ (r.pushToken)),
      clearPushToken: async (pushToken) =>
        (await tx`UPDATE identity.devices SET push_token = NULL WHERE push_token = ${pushToken}`)
          .count,
    },
    deletedAccounts: {
      findByUser: async (userId) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM identity.deleted_accounts WHERE user_id = ${userId}`)[0]
        ) ?? null,
    },
    bannedEmails: {
      insert: async ({ banId, emailHmac, expiresAt }) => {
        await tx`INSERT INTO identity.banned_emails (ban_id, email_hmac, expires_at)
          VALUES (${banId}, ${emailHmac}, ${expiresAt}) ON CONFLICT (ban_id) DO NOTHING`;
      },
      removeByBan: async (banId) => {
        await tx`DELETE FROM identity.banned_emails WHERE ban_id = ${banId}`;
      },
      isBanned: async (emailHmac, now) =>
        (
          await tx`SELECT 1 FROM identity.banned_emails WHERE email_hmac = ${emailHmac}
            AND (expires_at IS NULL OR expires_at > ${now}) LIMIT 1`
        ).length > 0,
    },
    bannedPhones: {
      insert: async ({ banId, phoneHmac, expiresAt }) => {
        await tx`INSERT INTO identity.banned_phones (ban_id, phone_hmac, expires_at)
          VALUES (${banId}, ${phoneHmac}, ${expiresAt}) ON CONFLICT (ban_id) DO NOTHING`;
      },
      removeByBan: async (banId) => {
        await tx`DELETE FROM identity.banned_phones WHERE ban_id = ${banId}`;
      },
      isBanned: async (phoneHmac, now) =>
        (
          await tx`SELECT 1 FROM identity.banned_phones WHERE phone_hmac = ${phoneHmac}
            AND (expires_at IS NULL OR expires_at > ${now}) LIMIT 1`
        ).length > 0,
    },
    inviteCodes: {
      insert: async (c) => {
        await tx`INSERT INTO identity.invite_codes (id, code_hash, college_id, label, max_uses, expires_at, created_at)
          VALUES (${c.id}, ${c.codeHash}, ${c.collegeId}, ${c.label}, ${c.maxUses}, ${c.expiresAt}, ${c.at})`;
      },
      findUsable: async (codeHash, collegeId, now) =>
        (
          await tx`SELECT id FROM identity.invite_codes
            WHERE code_hash = ${codeHash} AND college_id = ${collegeId} AND revoked_at IS NULL
              AND (expires_at IS NULL OR expires_at > ${now})
              AND (max_uses IS NULL OR uses < max_uses)`
        ).at(0)?.id ?? null,
      redeem: async (codeHash, collegeId, now) =>
        (
          await tx`UPDATE identity.invite_codes SET uses = uses + 1
            WHERE code_hash = ${codeHash} AND college_id = ${collegeId} AND revoked_at IS NULL
              AND (expires_at IS NULL OR expires_at > ${now})
              AND (max_uses IS NULL OR uses < max_uses)
            RETURNING id`
        ).at(0)?.id ?? null,
    },
    consents: {
      insert: async (c) => {
        await tx`INSERT INTO identity.consents (id, user_id, notice_version, purposes, granted_at, text_version)
          VALUES (${c.id}, ${c.userId}, ${c.noticeVersion}, ${c.purposes}, ${c.at}, ${c.textVersion ?? null})`;
      },
      listForUser: async (userId) =>
        /** @type {any} */ (
          await tx`SELECT notice_version, purposes, granted_at, withdrawn_at, text_version FROM identity.consents WHERE user_id = ${userId} ORDER BY granted_at`
        ),
      // Phase 15A: withdraws one purpose. A consent that also covers other purposes is withdrawn
      // and re-recorded without it (same notice and time), so the other purposes stand.
      withdrawPurpose: async (userId, purpose, at, newId) => {
        const rows = /** @type {any[]} */ (
          await tx`UPDATE identity.consents SET withdrawn_at = ${at}
            WHERE user_id = ${userId} AND ${purpose} = ANY(purposes) AND withdrawn_at IS NULL
            RETURNING notice_version, purposes, granted_at, text_version`
        );
        for (const row of rows) {
          const rest = row.purposes.filter((/** @type {string} */ p) => p !== purpose);
          if (rest.length === 0) continue;
          await tx`INSERT INTO identity.consents (id, user_id, notice_version, purposes, granted_at, text_version)
            VALUES (${newId()}, ${userId}, ${row.noticeVersion}, ${rest}, ${row.grantedAt}, ${row.textVersion ?? null})`;
        }
        return rows.length;
      },
    },
    legalHolds: {
      insert: async (h) => {
        await tx`INSERT INTO identity.legal_holds (id, user_id, reason, reference, placed_by, placed_at)
          VALUES (${h.id}, ${h.userId}, ${h.reason}, ${h.reference}, ${h.placedBy}, ${h.at})`;
      },
      active: async (userId) =>
        /** @type {any} */ (
          await tx`SELECT * FROM identity.legal_holds WHERE user_id = ${userId} AND released_at IS NULL
            ORDER BY placed_at`
        ),
      release: async (id, releasedBy, at) =>
        /** @type {string | null} */ (
          (
            await tx`UPDATE identity.legal_holds SET released_at = ${at}, released_by = ${releasedBy}
              WHERE id = ${id} AND released_at IS NULL RETURNING user_id`
          ).at(0)?.userId ?? null
        ),
    },
    piiAccess: { log: (/** @type {any} */ entry) => logPiiAccess(tx, entry) },
    retainedContacts: {
      find: async (userId) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM identity.retained_contacts WHERE user_id = ${userId}`)[0]
        ) ?? null,
      purge: async (now) =>
        (
          await tx`DELETE FROM identity.retained_contacts r WHERE purge_after < ${now}
            AND NOT EXISTS (SELECT 1 FROM identity.legal_holds h
              WHERE h.user_id = r.user_id AND h.released_at IS NULL)`
        ).count,
    },
    appealTokens: {
      insert: async ({ tokenHash, userId, at, expiresAt }) => {
        await tx`INSERT INTO identity.appeal_tokens (token_hash, user_id, created_at, expires_at)
          VALUES (${tokenHash}, ${userId}, ${at}, ${expiresAt})`;
      },
      resolve: async (tokenHash, now) =>
        /** @type {string | null} */ (
          (
            await tx`SELECT user_id FROM identity.appeal_tokens
              WHERE token_hash = ${tokenHash} AND expires_at > ${now}`
          )[0]?.userId ?? null
        ),
      purge: async (before) =>
        (await tx`DELETE FROM identity.appeal_tokens WHERE expires_at < ${before}`).count,
    },
    securityActions: {
      insert: async (a) => {
        await tx`INSERT INTO identity.security_actions (id, user_id, kind, token_hash, device_id, created_at, expires_at)
          VALUES (${a.id}, ${a.userId}, ${a.kind}, ${a.tokenHash}, ${a.deviceId}, ${a.at}, ${a.expiresAt})`;
      },
      findByTokenHashForUpdate: async (tokenHash) =>
        /** @type {any} */ (
          (
            await tx`SELECT * FROM identity.security_actions WHERE token_hash = ${tokenHash} FOR UPDATE`
          )[0]
        ) ?? null,
      markUsed: async (id, at) => {
        await tx`UPDATE identity.security_actions SET used_at = ${at} WHERE id = ${id}`;
      },
    },
    // Phase 33, Stage 6 (launch.waitlist.v1): email only, with consent.
    waitlist: {
      upsert: async (w) => {
        await tx`INSERT INTO identity.waitlist
            (email_hmac, email_enc, domain, marketing, consent_version, remove_hash, created_at)
          VALUES (${w.emailHmac}, ${w.emailEnc}, ${w.domain}, ${w.marketing}, ${w.consentVersion},
            ${w.removeHash}, ${w.at})
          ON CONFLICT (email_hmac) DO UPDATE SET email_enc = EXCLUDED.email_enc,
            marketing = EXCLUDED.marketing, consent_version = EXCLUDED.consent_version,
            remove_hash = EXCLUDED.remove_hash`;
      },
      remove: async (emailHmac, removeHash) =>
        (
          await tx`DELETE FROM identity.waitlist
            WHERE email_hmac = ${emailHmac} AND remove_hash = ${removeHash}`
        ).count,
    },
    retention: retentionQueries(tx),
  };
}

/** Distinct family ids of revoked rows. @param {readonly any[]} rows @returns {string[]} */
function familiesOf(rows) {
  return [...new Set(rows.map((r) => /** @type {string} */ (r.familyId)))];
}

/**
 * Retention deletes (docs/data-model.md, Retention).
 * @param {import('postgres').TransactionSql} tx
 */
function retentionQueries(tx) {
  return {
    /** Sessions that expired or were revoked before the cutoff. @param {Date} olderThan */
    purgeSessions: async (olderThan) =>
      (
        await tx`DELETE FROM identity.auth_sessions WHERE expires_at < ${olderThan} OR revoked_at < ${olderThan}`
      ).count,
    /** Ban records of bans that expired before the cutoff (emails and phones). @param {Date} olderThan */
    purgeExpiredBannedEmails: async (olderThan) =>
      (await tx`DELETE FROM identity.banned_emails WHERE expires_at <= ${olderThan}`).count +
      (await tx`DELETE FROM identity.banned_phones WHERE expires_at <= ${olderThan}`).count,
    /** Devices revoked before the cutoff. @param {Date} olderThan */
    purgeDevices: async (olderThan) =>
      (await tx`DELETE FROM identity.devices WHERE revoked_at < ${olderThan}`).count,
    /** Security links and appeal tokens that expired before the cutoff. @param {Date} olderThan */
    purgeSecurityActions: async (olderThan) =>
      (await tx`DELETE FROM identity.security_actions WHERE expires_at < ${olderThan}`).count +
      (await tx`DELETE FROM identity.appeal_tokens WHERE expires_at < ${olderThan}`).count,
    /** Accounts deleted before the cutoff (erasure). Cascades to sessions, devices, consents. @param {Date} olderThan */
    // A held account (or one whose erasure is still deferred) is never purged (ADR 0036).
    purgeDeletedUsers: async (olderThan) =>
      (
        await tx`DELETE FROM identity.users u WHERE deleted_at < ${olderThan}
          AND erasure_deferred_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM identity.legal_holds h WHERE h.user_id = u.id)`
      ).count,
    /** Phase 33: waitlist entries after 365 days, and addresses that now have an account. */
    purgeWaitlist: async () =>
      (
        await tx`DELETE FROM identity.waitlist w WHERE created_at < now() - interval '365 days'
          OR EXISTS (SELECT 1 FROM identity.users u WHERE u.email_hmac = w.email_hmac)`
      ).count,
    purgeRetainedContacts: async () =>
      (
        await tx`DELETE FROM identity.retained_contacts r WHERE purge_after < now()
          AND NOT EXISTS (SELECT 1 FROM identity.legal_holds h
            WHERE h.user_id = r.user_id AND h.released_at IS NULL)`
      ).count,
  };
}

/**
 * `date` columns come back as Date at midnight UTC; the domain uses `YYYY-MM-DD`.
 * @param {unknown} value
 */
function toDate(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
}

/**
 * Phase 26: campuses (published by platform) and the student's campus.
 * @param {import('postgres').TransactionSql} tx
 * @returns {import('../../ports.js').CampusStores}
 */
function campusStores(tx) {
  /** @param {any} rows */
  const all = (rows) => /** @type {any[]} */ (rows);
  return {
    contextOf: async (userId) => {
      const [row] = all(
        await tx`SELECT u.college_id, u.campus_id, c.name AS college_name,
            c.short_name AS college_short_name, c.cluster_id, k.name AS cluster_name
          FROM identity.users u
          JOIN platform.colleges_v c ON c.id = u.college_id
          LEFT JOIN platform.campus_clusters_v k ON k.id = c.cluster_id
          WHERE u.id = ${userId}`,
      );
      return row ?? null;
    },
    campusesOf: async (collegeIds) =>
      collegeIds.length === 0
        ? []
        : all(
            await tx`SELECT id, college_id, name, slug FROM platform.campuses_v
              WHERE college_id = ANY(${[...collegeIds]}::uuid[]) ORDER BY name, id`,
          ),
    setIfUnset: async (userId, campusId) =>
      (
        await tx`UPDATE identity.users SET campus_id = ${campusId}, updated_at = now()
          WHERE id = ${userId} AND campus_id IS NULL`
      ).count === 1,
    set: async (userId, campusId) => {
      await tx`UPDATE identity.users SET campus_id = ${campusId}, updated_at = now()
        WHERE id = ${userId}`;
    },
    pendingOf: async (userId) => {
      const [row] = all(
        await tx`SELECT * FROM identity.campus_change_requests
          WHERE user_id = ${userId} AND status = 'pending'`,
      );
      return row ?? null;
    },
    insertRequest: async (r) => {
      await tx`INSERT INTO identity.campus_change_requests
          (id, user_id, from_campus_id, to_campus_id, reason, created_at)
        VALUES (${r.id}, ${r.userId}, ${r.fromCampusId}, ${r.toCampusId}, ${r.reason}, ${r.at})`;
    },
    cancelPending: async (userId, at) =>
      (
        await tx`UPDATE identity.campus_change_requests SET status = 'cancelled', reviewed_at = ${at}
          WHERE user_id = ${userId} AND status = 'pending'`
      ).count === 1,
    requestForUpdate: async (id) => {
      const [row] = all(
        await tx`SELECT * FROM identity.campus_change_requests WHERE id = ${id} FOR UPDATE`,
      );
      return row ?? null;
    },
    decide: async (id, d) => {
      await tx`UPDATE identity.campus_change_requests
        SET status = ${d.status}, reviewed_by = ${d.staffId}, note = ${d.note}, reviewed_at = ${d.at}
        WHERE id = ${id}`;
    },
    listRequests: async (status, { limit, cursor }) =>
      all(
        cursor
          ? await tx`SELECT * FROM identity.campus_change_requests
              WHERE status = ${status} AND (created_at, id) > (${cursor.at}, ${cursor.id})
              ORDER BY created_at, id LIMIT ${limit}`
          : await tx`SELECT * FROM identity.campus_change_requests WHERE status = ${status}
              ORDER BY created_at, id LIMIT ${limit}`,
      ),
    requestsSince: async (userId, since) => {
      const [row] = all(
        await tx`SELECT count(*)::int AS n FROM identity.campus_change_requests
          WHERE user_id = ${userId} AND created_at >= ${since}`,
      );
      return Number(row?.n ?? 0);
    },
  };
}
