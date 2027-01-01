// @ts-check

/**
 * Postgres stores of admin (role `vouch_admin`), bound to one transaction.
 * @param {import('postgres').TransactionSql} tx
 * @returns {import('../../ports.js').AdminStores}
 */
export function createAdminStores(tx) {
  return {
    staff: {
      findByEmailHmac: async (emailHmac) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM admin.admin_users WHERE email_hmac = ${emailHmac}`)[0]
        ) ?? null,
      findById: async (id) =>
        /** @type {any} */ ((await tx`SELECT * FROM admin.admin_users WHERE id = ${id}`)[0]) ??
        null,
      insert: async (a) => {
        await tx`INSERT INTO admin.admin_users (id, email_hmac, display_name, role, password_hash,
            totp_secret_enc, mfa_enabled_at)
          VALUES (${a.id}, ${a.emailHmac}, ${a.displayName}, ${a.role}, ${a.passwordHash},
            ${a.totpSecretEnc}, ${a.mfaEnabledAt})`;
      },
      /** Records a TOTP step; false when that step (or a later one) was already used. */
      useTotpStep: async (id, step, at) =>
        (
          await tx`UPDATE admin.admin_users SET last_totp_step = ${step}, last_login_at = ${at}
            WHERE id = ${id} AND last_totp_step < ${step}`
        ).count === 1,
      countActiveAdmins: async () =>
        Number(
          (
            await tx`SELECT count(*)::int AS n FROM admin.admin_users
              WHERE role = 'admin' AND status = 'active'`
          )[0]?.n ?? 0,
        ),
      namesOf: async (ids) =>
        ids.length === 0
          ? new Map()
          : new Map(
              (await tx`SELECT id, display_name FROM admin.admin_users WHERE id = ANY(${ids})`).map(
                (r) => [/** @type {string} */ (r.id), /** @type {string} */ (r.displayName)],
              ),
            ),
    },
    // Phase 15A, Stage 5 (ADR 0036)
    lawful: {
      insert: async (r) => {
        await tx`INSERT INTO admin.lawful_requests (id, subject_user_id, authority, reference,
            legal_basis, scope, requested_by, hold_id, created_at)
          VALUES (${r.id}, ${r.subjectUserId}, ${r.authority}, ${r.reference}, ${r.legalBasis},
            ${r.scope}, ${r.requestedBy}, ${r.holdId}, ${r.at})`;
      },
      find: async (id) =>
        /** @type {any} */ ((await tx`SELECT * FROM admin.lawful_requests WHERE id = ${id}`)[0]) ??
        null,
      findForUpdate: async (id) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM admin.lawful_requests WHERE id = ${id} FOR UPDATE`)[0]
        ) ?? null,
      list: async ({ status, after, limit }) =>
        /** @type {any} */ (
          await tx`SELECT * FROM admin.lawful_requests WHERE status = ${status}
            AND (${after?.at ?? null}::timestamptz IS NULL
              OR (created_at, id) < (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
            ORDER BY created_at DESC, id DESC LIMIT ${limit}`
        ),
      setStatus: async (id, status, at) => {
        await tx`UPDATE admin.lawful_requests SET status = ${status},
            decided_at = CASE WHEN ${status} IN ('approved', 'rejected') THEN ${at} ELSE decided_at END,
            closed_at = CASE WHEN ${status} = 'closed' THEN ${at} ELSE closed_at END
          WHERE id = ${id}`;
      },
      insertDecision: async (d) =>
        (
          await tx`INSERT INTO admin.lawful_approvals (request_id, admin_id, decision, note, decided_at)
            VALUES (${d.requestId}, ${d.adminId}, ${d.decision}, ${d.note}, ${d.at})
            ON CONFLICT DO NOTHING`
        ).count === 1,
      decisionsOf: async (ids) =>
        ids.length === 0
          ? []
          : /** @type {any} */ (
              await tx`SELECT request_id, admin_id, decision, decided_at FROM admin.lawful_approvals
                WHERE request_id = ANY(${ids}) ORDER BY decided_at`
            ),
      insertDisclosure: async (d) => {
        await tx`INSERT INTO admin.lawful_disclosures (id, request_id, watermark, package_sha256, created_at, expires_at)
          VALUES (${d.id}, ${d.requestId}, ${d.watermark}, ${d.sha256}, ${d.at}, ${d.expiresAt})`;
        await tx`INSERT INTO admin.lawful_packages (disclosure_id, package_enc, expires_at)
          VALUES (${d.id}, ${d.packageEnc}, ${d.expiresAt})`;
      },
      disclosuresOf: async (ids) =>
        ids.length === 0
          ? []
          : /** @type {any} */ (
              await tx`SELECT * FROM admin.lawful_disclosures WHERE request_id = ANY(${ids})
                ORDER BY created_at`
            ),
      packageOf: async (requestId, now) =>
        /** @type {any} */ (
          (
            await tx`SELECT d.id, d.watermark, d.expires_at, p.package_enc
              FROM admin.lawful_disclosures d JOIN admin.lawful_packages p ON p.disclosure_id = d.id
              WHERE d.request_id = ${requestId} AND p.expires_at > ${now}
              ORDER BY d.created_at DESC LIMIT 1`
          )[0]
        ) ?? null,
      purgePackages: async (now) =>
        (await tx`DELETE FROM admin.lawful_packages WHERE expires_at <= ${now}`).count,
    },
    sessions: {
      insert: async (s) => {
        await tx`INSERT INTO admin.sessions (id, admin_id, created_at, expires_at)
          VALUES (${s.id}, ${s.adminId}, ${s.createdAt}, ${s.expiresAt})`;
      },
      isLive: async (id, adminId, now) =>
        (
          await tx`SELECT 1 FROM admin.sessions WHERE id = ${id} AND admin_id = ${adminId}
            AND revoked_at IS NULL AND expires_at > ${now}`
        ).length === 1,
      revoke: async (id, adminId, at) =>
        (
          await tx`UPDATE admin.sessions SET revoked_at = ${at}
            WHERE id = ${id} AND admin_id = ${adminId} AND revoked_at IS NULL`
        ).count === 1,
      revokeAllFor: async (adminId, at) =>
        (
          await tx`UPDATE admin.sessions SET revoked_at = ${at}
            WHERE admin_id = ${adminId} AND revoked_at IS NULL`
        ).count,
      purge: async (before) =>
        (await tx`DELETE FROM admin.sessions WHERE expires_at < ${before}`).count,
    },
    audit: {
      insert: async (e) => {
        await tx`INSERT INTO admin.audit_log (id, actor_id, action, target_type, target_id, details, request_id, created_at)
          VALUES (${e.id}, ${e.actorId}, ${e.action}, ${e.targetType}, ${e.targetId},
            ${tx.json(e.details)}, ${e.requestId}, ${e.createdAt})
          ON CONFLICT (id) DO NOTHING`;
      },
      list: async ({ before, limit, targetType, targetId }) =>
        /** @type {any} */ (
          await tx`SELECT * FROM admin.audit_log
            WHERE (${targetType ?? null}::text IS NULL OR target_type = ${targetType ?? null})
              AND (${targetId ?? null}::text IS NULL OR target_id = ${targetId ?? null})
              AND (${before?.at ?? null}::timestamptz IS NULL
                OR (created_at, id) < (${before?.at ?? null}::timestamptz, ${before?.id ?? null}::uuid))
            ORDER BY created_at DESC, id DESC LIMIT ${limit}`
        ),
      purge: async (olderThan) =>
        (await tx`DELETE FROM admin.audit_log WHERE created_at < ${olderThan}`).count,
    },
    flags: {
      list: async () =>
        /** @type {any} */ (
          await tx`SELECT key, enabled, rules, updated_at FROM platform.feature_flags ORDER BY key`
        ),
      put: async (key, enabled, rules, at) =>
        /** @type {any} */ (
          (
            await tx`INSERT INTO platform.feature_flags (key, enabled, rules, updated_at)
              VALUES (${key}, ${enabled}, ${tx.json(rules)}, ${at})
              ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled, rules = EXCLUDED.rules,
                updated_at = EXCLUDED.updated_at
              RETURNING key, enabled, rules, updated_at`
          )[0]
        ),
    },
    // Phase 33, Stage 6: college opening dates.
    openings: {
      list: async () =>
        /** @type {any} */ (
          await tx`SELECT c.id AS college_id, c.name, o.opens_at,
              (SELECT count(*)::int FROM identity.active_users_v u WHERE u.college_id = c.id) AS members
            FROM platform.colleges_v c
            LEFT JOIN platform.college_openings o ON o.college_id = c.id
            ORDER BY c.name LIMIT 1000`
        ),
      put: async (collegeId, opensAt, at) => {
        if (opensAt === null) {
          await tx`DELETE FROM platform.college_openings WHERE college_id = ${collegeId}`;
        } else {
          await tx`INSERT INTO platform.college_openings (college_id, opens_at, updated_at)
            VALUES (${collegeId}, ${opensAt}, ${at})
            ON CONFLICT (college_id) DO UPDATE SET opens_at = EXCLUDED.opens_at,
              updated_at = EXCLUDED.updated_at`;
        }
        const [row] = await tx`SELECT c.id AS college_id, c.name, o.opens_at,
            (SELECT count(*)::int FROM identity.active_users_v u WHERE u.college_id = c.id) AS members
          FROM platform.colleges_v c
          LEFT JOIN platform.college_openings o ON o.college_id = c.id
          WHERE c.id = ${collegeId}`;
        return /** @type {any} */ (row ?? null);
      },
    },
    platform: {
      collegeName: async (collegeId) =>
        /** @type {string | null} */ (
          (await tx`SELECT name FROM platform.colleges_v WHERE id = ${collegeId}`)[0]?.name ?? null
        ),
      completedDeletions: async (userIds) =>
        userIds.length === 0
          ? []
          : /** @type {any} */ (
              await tx`SELECT user_id, module FROM platform.deletion_tasks
                WHERE user_id = ANY(${userIds}) AND completed_at IS NOT NULL`
            ),
    },
  };
}
