// @ts-check
import { logPiiAccess } from '../../../../platform/pii-crypto.js';

/**
 * Postgres stores of safety (role `vouch_safety`), bound to one transaction.
 * @param {import('postgres').TransactionSql} tx
 * @returns {import('../../ports.js').SafetyStores}
 */
export function createSafetyStores(tx) {
  return {
    blocks: {
      insert: async (blockerId, blockedId, at) =>
        (
          await tx`INSERT INTO safety.blocks (blocker_id, blocked_id, created_at)
            VALUES (${blockerId}, ${blockedId}, ${at}) ON CONFLICT DO NOTHING`
        ).count === 1,
      remove: async (blockerId, blockedId) =>
        (
          await tx`DELETE FROM safety.blocks WHERE blocker_id = ${blockerId} AND blocked_id = ${blockedId}`
        ).count === 1,
      blockedBy: async (blockerId) =>
        /** @type {any} */ (
          await tx`SELECT blocked_id, created_at FROM safety.blocks
            WHERE blocker_id = ${blockerId} ORDER BY created_at DESC`
        ),
      othersOf: async (userId) =>
        (await tx`SELECT other_id FROM safety.block_pairs_v WHERE user_id = ${userId}`).map(
          (row) => /** @type {string} */ (row.otherId),
        ),
      blockersBetween: async (a, b) =>
        (
          await tx`SELECT blocker_id FROM safety.blocks
            WHERE (blocker_id = ${a} AND blocked_id = ${b}) OR (blocker_id = ${b} AND blocked_id = ${a})`
        ).map((row) => /** @type {string} */ (row.blockerId)),
      exists: async (a, b) =>
        (
          await tx`SELECT 1 FROM safety.block_pairs_v WHERE user_id = ${a} AND other_id = ${b} LIMIT 1`
        ).length === 1,
    },
    bans: {
      activeAmong: async (userIds, now) =>
        (
          await tx`SELECT user_id FROM safety.bans
            WHERE user_id = ANY(${userIds}) AND lifted_at IS NULL
              AND (expires_at IS NULL OR expires_at > ${now})`
        ).map((row) => /** @type {string} */ (row.userId)),
      // Phase 10
      insert: async (ban) =>
        (
          await tx`INSERT INTO safety.bans (id, user_id, reason, created_by, created_at, expires_at)
            VALUES (${ban.id}, ${ban.userId}, ${ban.reason}, ${ban.createdBy}, ${ban.createdAt}, ${ban.expiresAt})
            ON CONFLICT DO NOTHING`
        ).count === 1,
      findForUpdate: async (id) =>
        /** @type {any} */ ((await tx`SELECT * FROM safety.bans WHERE id = ${id} FOR UPDATE`)[0]) ??
        null,
      activeFor: async (userId) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM safety.bans WHERE user_id = ${userId} AND lifted_at IS NULL`)[0]
        ) ?? null,
      lift: async (id, by, at) => {
        await tx`UPDATE safety.bans SET lifted_at = ${at}, lifted_by = ${by} WHERE id = ${id} AND lifted_at IS NULL`;
      },
      list: async ({ active, before, limit, now }) =>
        /** @type {any} */ (
          await tx`SELECT * FROM safety.bans
            WHERE (${active}::boolean IS FALSE OR (lifted_at IS NULL AND (expires_at IS NULL OR expires_at > ${now})))
              AND (${before?.at ?? null}::timestamptz IS NULL OR (created_at, id) < (${before?.at ?? null}::timestamptz, ${before?.id ?? null}::uuid))
            ORDER BY created_at DESC, id DESC LIMIT ${limit}`
        ),
      expired: async (now, limit) =>
        /** @type {any} */ (
          await tx`SELECT id, user_id FROM safety.bans
            WHERE lifted_at IS NULL AND expires_at IS NOT NULL AND expires_at <= ${now}
            ORDER BY expires_at LIMIT ${limit}`
        ),
      purgeFinished: async (olderThan) =>
        (
          await tx`DELETE FROM safety.bans WHERE lifted_at < ${olderThan}
            OR (lifted_at IS NULL AND expires_at < ${olderThan})`
        ).count,
    },
    // Phase 18 (ADR 0069): feature restrictions.
    restrictions: {
      pendingReviewCount: async () =>
        Number(
          (
            await tx`SELECT count(*)::int AS n FROM safety.feature_restrictions
              WHERE review = 'pending' AND lifted_at IS NULL`
          )[0]?.n ?? 0,
        ),
      insert: async (r) =>
        (
          await tx`INSERT INTO safety.feature_restrictions (id, user_id, feature, source, trigger, reason,
              created_by, created_at, expires_at, review, anomaly_count)
            VALUES (${r.id}, ${r.userId}, ${r.feature}, ${r.source}, ${r.trigger}, ${r.reason},
              ${r.createdBy}, ${r.createdAt}, ${r.expiresAt}, ${r.review}, ${r.anomalyCount ?? null})
            ON CONFLICT DO NOTHING`
        ).count === 1,
      addReports: async (restrictionId, reports) => {
        for (const r of reports) {
          await tx`INSERT INTO safety.feature_restriction_reports (restriction_id, report_id, weight)
            VALUES (${restrictionId}, ${r.reportId}, ${r.weight}) ON CONFLICT DO NOTHING`;
        }
      },
      findForUpdate: async (id) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM safety.feature_restrictions WHERE id = ${id} FOR UPDATE`)[0]
        ) ?? null,
      find: async (id) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM safety.feature_restrictions WHERE id = ${id}`)[0]
        ) ?? null,
      openFor: async (userId, feature) =>
        /** @type {any} */ (
          (
            await tx`SELECT * FROM safety.feature_restrictions
              WHERE user_id = ${userId} AND feature = ${feature} AND lifted_at IS NULL FOR UPDATE`
          )[0]
        ) ?? null,
      activeAmong: async (userIds, feature, now) =>
        (
          await tx`SELECT user_id FROM safety.feature_restrictions
            WHERE user_id = ANY(${userIds}) AND feature = ${feature} AND lifted_at IS NULL
              AND (expires_at IS NULL OR expires_at > ${now})`
        ).map((row) => /** @type {string} */ (row.userId)),
      lift: async (id, by, at) => {
        await tx`UPDATE safety.feature_restrictions SET lifted_at = ${at}, lifted_by = ${by},
            review = CASE WHEN review = 'pending' THEN 'lifted' ELSE review END,
            reviewed_at = CASE WHEN review = 'pending' THEN ${at} ELSE reviewed_at END,
            reviewed_by = CASE WHEN review = 'pending' THEN ${by} ELSE reviewed_by END
          WHERE id = ${id} AND lifted_at IS NULL`;
      },
      keep: async (id, by, at) => {
        await tx`UPDATE safety.feature_restrictions SET review = 'kept', reviewed_at = ${at}, reviewed_by = ${by}
          WHERE id = ${id} AND review = 'pending'`;
      },
      reports: async (restrictionId) =>
        /** @type {any} */ (
          await tx`SELECT fr.report_id, fr.weight, r.reason, r.created_at
            FROM safety.feature_restriction_reports fr JOIN safety.reports r ON r.id = fr.report_id
            WHERE fr.restriction_id = ${restrictionId} ORDER BY r.created_at LIMIT 50`
        ),
      list: async ({ active, review, feature = null, before, limit, now }) =>
        /** @type {any} */ (
          await tx`SELECT * FROM safety.feature_restrictions
            WHERE (${active}::boolean IS FALSE OR (lifted_at IS NULL AND (expires_at IS NULL OR expires_at > ${now})))
              AND (${review}::text <> 'pending' OR review = 'pending')
              AND (${feature}::text IS NULL OR feature = ${feature})
              AND (${before?.at ?? null}::timestamptz IS NULL OR (created_at, id) < (${before?.at ?? null}::timestamptz, ${before?.id ?? null}::uuid))
            ORDER BY created_at DESC, id DESC LIMIT ${limit}`
        ),
      expired: async (now, limit) =>
        /** @type {any} */ (
          await tx`SELECT id, user_id FROM safety.feature_restrictions
            WHERE lifted_at IS NULL AND expires_at IS NOT NULL AND expires_at <= ${now}
            ORDER BY expires_at LIMIT ${limit}`
        ),
      purgeFinished: async (olderThan) =>
        (
          await tx`DELETE FROM safety.feature_restrictions WHERE lifted_at < ${olderThan}
            OR (lifted_at IS NULL AND expires_at < ${olderThan})`
        ).count,
    },
    reports: {
      insert: async (r) => {
        await tx`INSERT INTO safety.reports (id, reporter_id, target_id, context, reason, evidence,
            created_at, category, priority, via, sla_due_at, photo_ids, message_seqs, conversation_id,
            target_type, target_ref)
          VALUES (${r.id}, ${r.reporterId}, ${r.targetId ?? null}, ${r.context}, ${r.reason}, ${tx.json(r.evidence)},
            ${r.createdAt}, ${r.category ?? r.reason}, ${r.priority ?? 'standard'}, ${r.via ?? 'app'},
            ${r.slaDueAt ?? null}, ${r.photoIds ?? []}, ${r.messageSeqs ?? []}, ${r.conversationId ?? null},
            ${r.targetType ?? 'user'}, ${r.targetRef ?? null})`;
      },
      // Phase 16: a profile-scan report; false when an open one for the same person and
      // category already exists (the partial unique index), so repeat edits add nothing.
      insertScan: async (r) =>
        (
          await tx`INSERT INTO safety.reports (id, reporter_id, target_id, context, reason, evidence,
              created_at, category, priority, via, sla_due_at, target_type)
            VALUES (${r.id}, ${r.reporterId}, ${r.targetId}, 'profile', ${r.reason}, ${tx.json(r.evidence)},
              ${r.createdAt}, ${r.category}, ${r.priority}, 'profile_scan', ${r.slaDueAt}, 'user')
            ON CONFLICT (target_id, category) WHERE via = 'profile_scan' AND status = 'open' DO NOTHING`
        ).count === 1,
      find: async (id) =>
        /** @type {any} */ ((await tx`SELECT * FROM safety.reports WHERE id = ${id}`)[0]) ?? null,
      filedBy: async (reporterId) =>
        /** @type {any} */ (
          await tx`SELECT target_id, context, reason, status, created_at, closed_at
            FROM safety.reports WHERE reporter_id = ${reporterId} ORDER BY created_at`
        ),
      findForUpdate: async (id) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM safety.reports WHERE id = ${id} FOR UPDATE`)[0]
        ) ?? null,
      resolve: async (id, { status, resolution, by, note, at }) => {
        await tx`UPDATE safety.reports SET status = ${status}, resolution = ${resolution},
            resolved_by = ${by}, resolution_note = ${note}, closed_at = ${at}
          WHERE id = ${id} AND status = 'open'`;
      },
      list: async ({ status, after, limit, priority = null }) =>
        priority
          ? /** @type {any} */ (
              // Phase 15A: priority cases, most urgent deadline first.
              await tx`SELECT * FROM safety.reports
                WHERE status = ${status} AND priority <> 'standard' AND target_type = 'user'
                  AND (${priority} = 'any_priority' OR priority = ${priority})
                  AND (${after?.at ?? null}::timestamptz IS NULL OR (sla_due_at, id) > (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
                ORDER BY sla_due_at, id LIMIT ${limit}`
            )
          : /** @type {any} */ (
              await tx`SELECT * FROM safety.reports
                WHERE status = ${status} AND target_type = 'user'
                  AND (${after?.at ?? null}::timestamptz IS NULL OR (created_at, id) > (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
                ORDER BY created_at, id LIMIT ${limit}`
            ),
      /** Phase 15B (ADR 0041): reports on posts and clubs, oldest first. */
      listContent: async ({ status, after, limit }) =>
        /** @type {any} */ (
          await tx`SELECT * FROM safety.reports
            WHERE status = ${status} AND target_type <> 'user'
              AND (${after?.at ?? null}::timestamptz IS NULL OR (created_at, id) > (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
            ORDER BY created_at, id LIMIT ${limit}`
        ),
      recentAgainstRef: async (targetType, targetRef, since) =>
        /** @type {any} */ (
          await tx`SELECT id, reporter_id, created_at FROM safety.reports
            WHERE target_type = ${targetType} AND target_ref = ${targetRef} AND created_at >= ${since}
            ORDER BY created_at`
        ),
      countAgainstRef: async (targetType, targetRef, exceptId) =>
        Number(
          (
            await tx`SELECT count(*)::int AS n FROM safety.reports
              WHERE target_type = ${targetType} AND target_ref = ${targetRef} AND id <> ${exceptId}`
          )[0]?.n ?? 0,
        ),
      // Phase 18: the radar reports against a person since a time, oldest first.
      recentRadarAgainst: async (targetId, since) =>
        /** @type {any} */ (
          await tx`SELECT id, reporter_id FROM safety.reports
            WHERE context = 'radar' AND target_id = ${targetId} AND created_at >= ${since}
            ORDER BY created_at`
        ),
      distinctReportersSince: async (targetId, since, exclude) =>
        Number(
          (
            await tx`SELECT count(DISTINCT reporter_id)::int AS n FROM safety.reports
              WHERE target_id = ${targetId} AND created_at >= ${since} AND reporter_id <> ${exclude}`
          )[0]?.n ?? 0,
        ),
      countAgainst: async (targetId, exceptId) =>
        Number(
          (
            await tx`SELECT count(*)::int AS n FROM safety.reports
              WHERE target_id = ${targetId} AND id <> ${exceptId}`
          )[0]?.n ?? 0,
        ),
      openSystemReportFor: async (targetId, systemId) =>
        (
          await tx`SELECT 1 FROM safety.reports WHERE target_id = ${targetId}
            AND reporter_id = ${systemId} AND status = 'open' LIMIT 1`
        ).length === 1,
      purgeClosed: async (olderThan) =>
        (await tx`DELETE FROM safety.reports WHERE closed_at < ${olderThan}`).count,
      // Phase 15A (ADR 0034): a dismissed flag's messages go after 30 days (the count stays
      // for rule precision); every decided flag goes after a year, like report evidence.
      purgeChatFlags: async (dismissedBefore, decidedBefore) => {
        await tx`UPDATE safety.chat_flags SET context = '[]'::jsonb
          WHERE status = 'dismissed' AND decided_at < ${dismissedBefore} AND context <> '[]'::jsonb`;
        return (
          await tx`DELETE FROM safety.chat_flags
            WHERE status <> 'open' AND decided_at < ${decidedBefore}`
        ).count;
      },
    },
    verifications: {
      forUser: async (userId) =>
        /** @type {any} */ (
          await tx`SELECT status, submitted_at, decided_at, path, review_reason FROM safety.verification_reviews
            WHERE user_id = ${userId} ORDER BY submitted_at`
        ),
      insert: async (v) =>
        (
          await tx`INSERT INTO safety.verification_reviews (id, user_id, id_image_key, selfie_image_key,
              submitted_at, path, id_back_image_key, liveness_frame_key, face_check_id,
              face_similarity, liveness_confidence, dedupe_hits, images_sealed, review_reason)
            VALUES (${v.id}, ${v.userId}, ${v.idImageKey ?? null}, ${v.selfieImageKey ?? null}, ${v.submittedAt},
              ${v.path ?? 'id_card'}, ${v.idBackImageKey ?? null}, ${v.livenessFrameKey ?? null},
              ${v.faceCheckId ?? null}, ${v.faceSimilarity ?? null}, ${v.livenessConfidence ?? null},
              ${tx.json(v.dedupeHits ?? [])}, ${v.imagesSealed ?? false}, ${v.reviewReason ?? null})
            ON CONFLICT (id) DO NOTHING`
        ).count === 1,
      find: async (id) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM safety.verification_reviews WHERE id = ${id}`)[0]
        ) ?? null,
      findForUpdate: async (id) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM safety.verification_reviews WHERE id = ${id} FOR UPDATE`)[0]
        ) ?? null,
      pendingFor: async (userId) =>
        /** @type {any} */ (
          (
            await tx`SELECT * FROM safety.verification_reviews
              WHERE user_id = ${userId} AND status = 'pending'`
          )[0]
        ) ?? null,
      /** Phase 32: accounts held for a person to check, and how long the oldest has waited. */
      pendingStats: async (now) => {
        const [row] = await tx`SELECT count(*)::int AS n, min(submitted_at) AS oldest
          FROM safety.verification_reviews WHERE status = 'pending'`;
        const oldest = row?.oldest ? new Date(row.oldest).getTime() : null;
        return {
          pending: Number(row?.n ?? 0),
          oldestSeconds:
            oldest === null ? 0 : Math.max(0, Math.round((now.getTime() - oldest) / 1000)),
        };
      },
      /** Phase 15A: the liveness frame goes at the decision. */
      clearFrame: async (id) => {
        await tx`UPDATE safety.verification_reviews SET liveness_frame_key = NULL WHERE id = ${id}`;
      },
      decide: async (id, { status, by, reason, at }) => {
        await tx`UPDATE safety.verification_reviews SET status = ${status}, decided_by = ${by},
            decision_reason = ${reason}, decided_at = ${at}
          WHERE id = ${id} AND status = 'pending'`;
      },
      /** Phase 30 (A3): the college a moderator confirmed on approving a face upgrade. */
      confirmCollege: async (id, collegeId) => {
        await tx`UPDATE safety.verification_reviews SET confirmed_college_id = ${collegeId}
          WHERE id = ${id}`;
      },
      /** Phase 15A: the moderator's written override of a possible ban evasion. */
      recordBanEvasionOverride: async (id, { by, reason }) => {
        await tx`UPDATE safety.verification_reviews SET ban_evasion_override_by = ${by},
            ban_evasion_override_reason = ${reason} WHERE id = ${id}`;
      },
      list: async ({ status, after, limit }) =>
        /** @type {any} */ (
          await tx`SELECT * FROM safety.verification_reviews
            WHERE status = ${status}
              AND (${after?.at ?? null}::timestamptz IS NULL OR (submitted_at, id) > (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
            ORDER BY submitted_at, id LIMIT ${limit}`
        ),
      imagesDecidedBefore: async (before, limit) =>
        /** @type {any} */ (
          await tx`SELECT id, id_image_key, selfie_image_key, id_back_image_key, liveness_frame_key
            FROM safety.verification_reviews
            WHERE decided_at < ${before} AND (id_image_key IS NOT NULL OR selfie_image_key IS NOT NULL
              OR id_back_image_key IS NOT NULL OR liveness_frame_key IS NOT NULL)
            ORDER BY decided_at LIMIT ${limit}`
        ),
      clearImages: async (ids) => {
        if (ids.length > 0) {
          await tx`UPDATE safety.verification_reviews SET id_image_key = NULL, selfie_image_key = NULL,
            id_back_image_key = NULL, liveness_frame_key = NULL
            WHERE id = ANY(${ids})`;
        }
      },
    },
    rejections: {
      record: async (uploadId, userId, at) => {
        await tx`INSERT INTO safety.photo_rejections (upload_id, user_id, rejected_at)
          VALUES (${uploadId}, ${userId}, ${at}) ON CONFLICT DO NOTHING`;
      },
      countSince: async (userId, since) =>
        Number(
          (
            await tx`SELECT count(*)::int AS n FROM safety.photo_rejections
              WHERE user_id = ${userId} AND rejected_at >= ${since}`
          )[0]?.n ?? 0,
        ),
      purge: async (olderThan) =>
        (await tx`DELETE FROM safety.photo_rejections WHERE rejected_at < ${olderThan}`).count,
    },
    // Phase 15A, Stage 5 (ADR 0037): the public grievance and takedown form.
    grievances: {
      insert: async (g) => {
        await tx`INSERT INTO safety.grievances (id, reference, kind, target_user_id, target_text,
            description, order_reference, contact_name, contact_email_enc, ack_due_at,
            resolve_due_at, created_at)
          VALUES (${g.id}, ${g.reference}, ${g.kind}, ${g.targetUserId}, ${g.targetText},
            ${g.description}, ${g.orderReference}, ${g.contactName}, ${g.contactEmailEnc},
            ${g.ackDueAt}, ${g.resolveDueAt}, ${g.at})`;
      },
      linkReport: async (id, reportId) => {
        await tx`UPDATE safety.grievances SET report_id = ${reportId} WHERE id = ${id}`;
      },
      markAcknowledged: async (id, at) => {
        await tx`UPDATE safety.grievances SET acknowledged_at = ${at}
          WHERE id = ${id} AND acknowledged_at IS NULL`;
      },
      findForUpdate: async (id) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM safety.grievances WHERE id = ${id} FOR UPDATE`)[0]
        ) ?? null,
      resolve: async (id, { status, note, staffId, at }) => {
        await tx`UPDATE safety.grievances SET status = ${status}, resolution_note = ${note},
            resolved_by = ${staffId}, resolved_at = ${at}
          WHERE id = ${id} AND status = 'open'`;
      },
      list: async ({ status, offset, limit }) =>
        /** @type {any} */ (
          status === 'open'
            ? await tx`SELECT * FROM safety.grievances WHERE status = 'open'
                ORDER BY resolve_due_at, id LIMIT ${limit} OFFSET ${offset}`
            : await tx`SELECT * FROM safety.grievances WHERE status = ${status}
                ORDER BY resolved_at DESC, id LIMIT ${limit} OFFSET ${offset}`
        ),
      unacknowledged: async (limit) =>
        /** @type {any} */ (
          await tx`SELECT * FROM safety.grievances WHERE acknowledged_at IS NULL
            ORDER BY created_at LIMIT ${limit}`
        ),
      overdue: async (now) =>
        Number(
          (
            await tx`SELECT count(*)::int AS n FROM safety.grievances
              WHERE status = 'open' AND resolve_due_at < ${now}`
          )[0]?.n ?? 0,
        ),
      // One year after closure (lawyer to set; the Start Plan's data table).
      purgeClosed: async (before) =>
        (await tx`DELETE FROM safety.grievances WHERE status <> 'open' AND resolved_at < ${before}`)
          .count,
    },
    cases: {
      markDisabled: async (id, at) => {
        await tx`UPDATE safety.reports SET content_disabled_at = ${at} WHERE id = ${id}`;
      },
      markReviewed: async (id, at) => {
        await tx`UPDATE safety.reports SET reviewed_at = COALESCE(reviewed_at, ${at}) WHERE id = ${id}`;
      },
      markRestored: async (id, by, at) => {
        await tx`UPDATE safety.reports SET restored_at = ${at}, restored_by = ${by} WHERE id = ${id}`;
      },
      markBurst: async (ids) => {
        if (ids.length > 0) await tx`UPDATE safety.reports SET burst = true WHERE id = ANY(${ids})`;
      },
      escalateRef: async (targetType, targetRef, priority, dueAt) =>
        (
          await tx`UPDATE safety.reports SET priority = ${priority}, sla_due_at = ${dueAt}
            WHERE target_type = ${targetType} AND target_ref = ${targetRef} AND status = 'open'
              AND priority = 'standard'`
        ).count,
      escalate: async (targetId, priority, dueAt) =>
        (
          await tx`UPDATE safety.reports SET priority = ${priority}, sla_due_at = ${dueAt}
            WHERE target_id = ${targetId} AND status = 'open' AND priority = 'standard'`
        ).count,
      recentAgainst: async (targetId, since) =>
        /** @type {any} */ (
          await tx`SELECT id, reporter_id, created_at FROM safety.reports
            WHERE target_id = ${targetId} AND created_at >= ${since} ORDER BY created_at`
        ),
      addAlert: async (id, hour) => {
        await tx`UPDATE safety.reports SET alerts_sent = array_append(alerts_sent, ${hour}::int)
          WHERE id = ${id} AND NOT (${hour}::int = ANY(alerts_sent))`;
      },
      openPriority: async (limit) =>
        /** @type {any} */ (
          await tx`SELECT * FROM safety.reports WHERE status = 'open' AND priority <> 'standard'
            ORDER BY sla_due_at LIMIT ${limit}`
        ),
      standing: async (userId) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM safety.reporter_standing WHERE user_id = ${userId}`)[0]
        ) ?? null,
      addWrongful: async (userId, at) =>
        /** @type {any} */ (
          (
            await tx`INSERT INTO safety.reporter_standing (user_id, wrongful_reports, updated_at)
              VALUES (${userId}, 1, ${at})
              ON CONFLICT (user_id) DO UPDATE SET wrongful_reports = reporter_standing.wrongful_reports + 1,
                updated_at = EXCLUDED.updated_at
              RETURNING *`
          )[0]
        ),
      setStanding: async (userId, { warnedAt, limitedUntil }) => {
        await tx`UPDATE safety.reporter_standing SET
            warned_at = COALESCE(${warnedAt}, warned_at),
            limited_until = COALESCE(${limitedUntil}, limited_until)
          WHERE user_id = ${userId}`;
      },
      insertWarning: async (w) => {
        await tx`INSERT INTO safety.warnings (id, user_id, reason, report_id, created_at)
          VALUES (${w.id}, ${w.userId}, ${w.reason}, ${w.reportId ?? null}, ${w.at})`;
      },
      warningsOf: async (userId) =>
        /** @type {any} */ (
          await tx`SELECT * FROM safety.warnings WHERE user_id = ${userId}
            ORDER BY created_at DESC LIMIT 100`
        ),
      ackWarning: async (id, userId, at) =>
        /** @type {any} */ (
          (
            await tx`UPDATE safety.warnings SET acknowledged_at = COALESCE(acknowledged_at, ${at})
              WHERE id = ${id} AND user_id = ${userId} RETURNING *`
          )[0]
        ) ?? null,
      insertFlag: async (f) =>
        (
          await tx`INSERT INTO safety.chat_flags (id, conversation_id, seq, sender_id, recipient_id,
              rule_id, rule_version, severity, context, created_at)
            VALUES (${f.id}, ${f.conversationId}, ${f.seq}, ${f.senderId}, ${f.recipientId}, ${f.ruleId},
              ${f.ruleVersion}, ${f.severity}, ${tx.json(f.context)}, ${f.at})
            ON CONFLICT (conversation_id, seq, rule_id) DO NOTHING`
        ).count === 1,
      flags: async ({ status, after, limit }) =>
        /** @type {any} */ (
          await tx`SELECT * FROM safety.chat_flags WHERE status = ${status}
            AND (${after?.at ?? null}::timestamptz IS NULL OR (created_at, id) > (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
            ORDER BY created_at, id LIMIT ${limit}`
        ),
      flagForUpdate: async (id) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM safety.chat_flags WHERE id = ${id} FOR UPDATE`)[0]
        ) ?? null,
      decideFlag: async (id, status, by, at) =>
        /** @type {any} */ (
          (
            await tx`UPDATE safety.chat_flags SET status = ${status}, decided_by = ${by}, decided_at = ${at}
              WHERE id = ${id} RETURNING *`
          )[0]
        ),
      rulePrecision: async () =>
        /** @type {any} */ (
          await tx`SELECT rule_id, rule_version,
              count(*) FILTER (WHERE status = 'confirmed')::int AS confirmed,
              count(*) FILTER (WHERE status = 'dismissed')::int AS dismissed,
              count(*) FILTER (WHERE status = 'open')::int AS open
            FROM safety.chat_flags GROUP BY rule_id, rule_version ORDER BY rule_id, rule_version`
        ),
      insertAppeal: async (a) =>
        (
          await tx`INSERT INTO safety.appeals (id, ban_id, user_id, statement, created_at)
            VALUES (${a.id}, ${a.banId}, ${a.userId}, ${a.statement}, ${a.at})
            ON CONFLICT (ban_id) DO NOTHING`
        ).count === 1,
      appealForBan: async (banId) =>
        /** @type {any} */ ((await tx`SELECT * FROM safety.appeals WHERE ban_id = ${banId}`)[0]) ??
        null,
      latestAppealFor: async (userId) =>
        /** @type {any} */ (
          (
            await tx`SELECT * FROM safety.appeals WHERE user_id = ${userId}
              ORDER BY created_at DESC LIMIT 1`
          )[0]
        ) ?? null,
      appeals: async ({ status, after, limit }) =>
        /** @type {any} */ (
          await tx`SELECT a.*, b.reason AS ban_reason FROM safety.appeals a
            JOIN safety.bans b ON b.id = a.ban_id
            WHERE a.status = ${status}
              AND (${after?.at ?? null}::timestamptz IS NULL OR (a.created_at, a.id) > (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
            ORDER BY a.created_at, a.id LIMIT ${limit}`
        ),
      appealForUpdate: async (id) =>
        /** @type {any} */ (
          (
            await tx`SELECT a.*, b.reason AS ban_reason FROM safety.appeals a
              JOIN safety.bans b ON b.id = a.ban_id WHERE a.id = ${id} FOR UPDATE OF a`
          )[0]
        ) ?? null,
      decideAppeal: async (id, { status, by, note, at }) => {
        await tx`UPDATE safety.appeals SET status = ${status}, decided_by = ${by},
            decision_note = ${note}, decided_at = ${at} WHERE id = ${id}`;
      },
      insertRequest: async (r) =>
        (
          await tx`INSERT INTO safety.verification_requests (id, user_id, requested_by, report_id,
              reason, due_at, created_at)
            VALUES (${r.id}, ${r.userId}, ${r.requestedBy}, ${r.reportId ?? null}, ${r.reason}, ${r.dueAt}, ${r.at})
            ON CONFLICT DO NOTHING`
        ).count === 1,
      openRequest: async (userId) =>
        /** @type {any} */ (
          (
            await tx`SELECT * FROM safety.verification_requests
              WHERE user_id = ${userId} AND status = 'open'`
          )[0]
        ) ?? null,
      /** Phase 15A: the open request, or one waiting for a moderator ('in_review'). */
      activeRequest: async (userId) =>
        /** @type {any} */ (
          (
            await tx`SELECT * FROM safety.verification_requests
              WHERE user_id = ${userId} AND status IN ('open', 'in_review')`
          )[0]
        ) ?? null,
      requestById: async (id) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM safety.verification_requests WHERE id = ${id}`)[0]
        ) ?? null,
      requestForUpdate: async (id) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM safety.verification_requests WHERE id = ${id} FOR UPDATE`)[0]
        ) ?? null,
      /** A Path 1 liveness pass: the sealed best frame waits for a moderator (ADR 0035). */
      requestToReview: async (id, { faceCheckId, frameKey }) =>
        (
          await tx`UPDATE safety.verification_requests SET status = 'in_review',
              match_path = 'path1', face_check_id = ${faceCheckId}, frame_key = ${frameKey}
            WHERE id = ${id} AND status = 'open'`
        ).count === 1,
      decideRequest: async (id, { status, by, note, at }) =>
        (
          await tx`UPDATE safety.verification_requests SET status = ${status},
              decided_by = ${by}, decision_note = ${note}, decided_at = ${at}, frame_key = NULL
            WHERE id = ${id} AND status = 'in_review'`
        ).count === 1,
      latestRequest: async (userId) =>
        /** @type {any} */ (
          (
            await tx`SELECT * FROM safety.verification_requests WHERE user_id = ${userId}
              ORDER BY created_at DESC LIMIT 1`
          )[0]
        ) ?? null,
      closeRequest: async (id, { status, faceCheckId, frameKey, at, matchPath }) =>
        (
          await tx`UPDATE safety.verification_requests SET status = ${status},
              face_check_id = ${faceCheckId ?? null}, frame_key = ${frameKey ?? null}, decided_at = ${at},
              match_path = COALESCE(${matchPath ?? null}, match_path)
            WHERE id = ${id} AND status = 'open'`
        ).count === 1,
      releaseRequestFrames: async (frameKeys) => {
        if (frameKeys.length === 0) return;
        await tx`UPDATE safety.verification_requests SET frame_key = NULL
          WHERE frame_key = ANY(${frameKeys})`;
      },
      requests: async ({ status, after, limit }) =>
        /** @type {any} */ (
          await tx`SELECT * FROM safety.verification_requests WHERE status = ${status}
            AND (${after?.at ?? null}::timestamptz IS NULL OR (created_at, id) < (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
            ORDER BY created_at DESC, id DESC LIMIT ${limit}`
        ),
      overdueRequests: async (now, limit) =>
        /** @type {any} */ (
          await tx`SELECT * FROM safety.verification_requests WHERE status = 'open' AND due_at < ${now}
            ORDER BY due_at LIMIT ${limit}`
        ),
      staleRequestFrames: async (before, limit) =>
        /** @type {any} */ (
          await tx`SELECT id, frame_key FROM safety.verification_requests
            WHERE frame_key IS NOT NULL AND decided_at < ${before} LIMIT ${limit}`
        ),
      clearRequestFrame: async (id) => {
        await tx`UPDATE safety.verification_requests SET frame_key = NULL WHERE id = ${id}`;
      },
    },
    path2: {
      referencePhoto: async (userId) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM safety.reference_photos WHERE user_id = ${userId}`)[0]
        ) ?? null,
      /** Replaces the reference photo; returns the previous object key (to delete). */
      setReferencePhoto: async (userId, { objectKey, contentType, at }) => {
        const [old] =
          await tx`SELECT object_key FROM safety.reference_photos WHERE user_id = ${userId} FOR UPDATE`;
        await tx`INSERT INTO safety.reference_photos (user_id, object_key, content_type, created_at)
          VALUES (${userId}, ${objectKey}, ${contentType}, ${at})
          ON CONFLICT (user_id) DO UPDATE SET object_key = EXCLUDED.object_key,
            content_type = EXCLUDED.content_type, created_at = EXCLUDED.created_at`;
        return /** @type {string | null} */ (old?.objectKey ?? null);
      },
      insertFaceCheck: async (c) => {
        await tx`INSERT INTO safety.face_checks (id, user_id, session_id, via_link, created_at)
          VALUES (${c.id}, ${c.userId}, ${c.sessionId}, ${c.viaLink}, ${c.at})`;
      },
      faceCheck: async (id) =>
        /** @type {any} */ ((await tx`SELECT * FROM safety.face_checks WHERE id = ${id}`)[0]) ??
        null,
      faceCheckForUpdate: async (id) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM safety.face_checks WHERE id = ${id} FOR UPDATE`)[0]
        ) ?? null,
      // Phase 30 (owner correction A5): `attemptsOnly` leaves out provider errors, which do not
      // use up the daily attempts (they still count as sessions).
      faceChecksSince: async (userId, since, { attemptsOnly = false } = {}) =>
        Number(
          (
            await tx`SELECT count(*)::int AS n FROM safety.face_checks
              WHERE user_id = ${userId} AND created_at >= ${since}
                AND (${!attemptsOnly} OR failure IS NULL OR failure NOT IN ('provider', 'abandoned'))`
          )[0]?.n ?? 0,
        ),
      /** Phase 32: every face-check session of the whole service since a time (FACE_DAILY_CAP). */
      allFaceChecksSince: async (since) =>
        Number(
          (
            await tx`SELECT count(*)::int AS n FROM safety.face_checks WHERE created_at >= ${since}`
          )[0]?.n ?? 0,
        ),
      /** Phase 30: provider errors of the age estimate since a time (retry once, then review). */
      ageFailuresSince: async (userId, since) =>
        Number(
          (
            await tx`SELECT count(*)::int AS n FROM safety.face_checks
              WHERE user_id = ${userId} AND created_at >= ${since}
                AND failure = 'provider' AND review_reason = 'age_unavailable'`
          )[0]?.n ?? 0,
        ),
      latestFaceCheck: async (userId) =>
        /** @type {any} */ (
          (
            await tx`SELECT * FROM safety.face_checks WHERE user_id = ${userId}
              AND status <> 'started' ORDER BY completed_at DESC LIMIT 1`
          )[0]
        ) ?? null,
      /** Records the outcome once: false when another request already did (a replay). */
      completeFaceCheck: async (id, f) =>
        (
          await tx`UPDATE safety.face_checks SET status = ${f.status}, failure = ${f.failure},
              liveness_confidence = ${f.livenessConfidence}, similarity = ${f.similarity},
              frame_key = ${f.frameKey}, dedupe_hits = ${tx.json(f.dedupeHits)}, completed_at = ${f.at},
              decision = ${f.decision ?? null}, review_reason = ${f.reviewReason ?? null}
            WHERE id = ${id} AND status = 'started'`
        ).count === 1,
      /**
       * Phase 32: reserves the key of the frame a still-open check is about to write, before the
       * write, so a crash between the write and the decision never leaves an untracked frame. A
       * retry of the same check reuses the reserved key. Null when the check is already decided.
       */
      reserveFrame: async (id, key) =>
        /** @type {string | null} */ (
          (
            await tx`UPDATE safety.face_checks SET frame_key = COALESCE(frame_key, ${key})
              WHERE id = ${id} AND status = 'started' RETURNING frame_key`
          )[0]?.frameKey ?? null
        ),
      /** Phase 32: open checks older than the cutoff (result never read), oldest first. */
      abandonedChecks: async (before, limit) =>
        /** @type {any} */ (
          await tx`SELECT id, frame_key FROM safety.face_checks
            WHERE status = 'started' AND created_at < ${before}
            ORDER BY created_at LIMIT ${limit}`
        ),
      /** Phase 32: closes an open check as abandoned (not a used attempt); false if decided. */
      abandonCheck: async (id, at) =>
        (
          await tx`UPDATE safety.face_checks SET status = 'failed', failure = 'abandoned',
              frame_key = NULL, completed_at = ${at}
            WHERE id = ${id} AND status = 'started'`
        ).count === 1,
      /** The passed check's frame moves to the review; the check no longer owns it. */
      releaseFrame: async (id) => {
        await tx`UPDATE safety.face_checks SET frame_key = NULL WHERE id = ${id}`;
      },
      /** Frames of checks never submitted, older than the cutoff (pending at most 30 days). */
      staleFrames: async (before, limit) =>
        /** @type {any} */ (
          await tx`SELECT id, frame_key FROM safety.face_checks
            WHERE frame_key IS NOT NULL AND created_at < ${before}
              AND template_status IS DISTINCT FROM 'pending'
              AND template_status IS DISTINCT FROM 'failed'
            ORDER BY created_at LIMIT ${limit}`
        ),
      // Phase 30 (ADR 0140, owner fix 1): the template of an automatically approved face
      // sign-up is saved before the account is activated, with retries.
      /** Marks a passed check as waiting for its template (in the approval transaction). */
      markTemplatePending: async (id, at) => {
        await tx`UPDATE safety.face_checks SET template_status = 'pending', template_attempts = 0,
            template_next_at = ${at}, template_error = NULL WHERE id = ${id}`;
      },
      /** Locks the check while its template is saved (one saver at a time). */
      templateCheckForUpdate: async (id) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM safety.face_checks WHERE id = ${id} FOR UPDATE`)[0]
        ) ?? null,
      /** A failed try: the next one is due at `nextAt`; `failed` once the tries are used up. */
      templateFailed: async (id, { error, nextAt, failed }) => {
        await tx`UPDATE safety.face_checks SET template_attempts = template_attempts + 1,
            template_error = ${error}, template_next_at = ${nextAt},
            template_status = ${failed ? 'failed' : 'pending'}
          WHERE id = ${id} AND template_status IN ('pending', 'failed')`;
      },
      /**
       * The template is saved. The frame key stays until the object is deleted (then
       * `releaseFrame`); if that delete fails, retention finds and removes it.
       */
      templateSaved: async (id) => {
        await tx`UPDATE safety.face_checks SET template_status = 'saved', template_next_at = NULL,
            template_error = NULL WHERE id = ${id}`;
      },
      /** One template saver at a time, for every account (released at commit); false if busy. */
      tryLockTemplates: async () =>
        Boolean(
          (
            await tx`SELECT pg_try_advisory_xact_lock(hashtextextended('safety:face-templates', 0)) AS ok`
          )[0]?.ok,
        ),
      /** The check became a manual review (a duplicate or banned face found while saving). */
      templateDropped: async (id, reason) => {
        await tx`UPDATE safety.face_checks SET template_status = NULL, template_next_at = NULL,
            decision = 'manual_review', review_reason = ${reason} WHERE id = ${id}`;
      },
      /** Staff retry: the tries start again now. */
      retryTemplate: async (id, at) =>
        (
          await tx`UPDATE safety.face_checks SET template_status = 'pending', template_attempts = 0,
              template_next_at = ${at}, template_error = NULL
            WHERE id = ${id} AND template_status = 'failed'`
        ).count === 1,
      /** Checks whose template try is due (pending only; failed ones wait for staff). */
      templatesDue: async (at, limit) =>
        (
          await tx`SELECT id FROM safety.face_checks
            WHERE template_status = 'pending' AND template_next_at <= ${at}
            ORDER BY template_next_at LIMIT ${limit}`
        ).map((r) => /** @type {string} */ (r.id)),
      /** Counts for the metrics: waiting, and failed (staff alerted). */
      templateCounts: async () => {
        const [row] = await tx`SELECT
            count(*) FILTER (WHERE template_status = 'pending')::int AS pending,
            count(*) FILTER (WHERE template_status = 'failed')::int AS failed
          FROM safety.face_checks WHERE template_status IN ('pending', 'failed')`;
        return { pending: Number(row?.pending ?? 0), failed: Number(row?.failed ?? 0) };
      },
      /** Failed template saves, for staff (no images, no personal data). */
      failedTemplates: async (limit) =>
        /** @type {any} */ (
          await tx`SELECT id, user_id, template_attempts, template_error, completed_at
            FROM safety.face_checks WHERE template_status = 'failed'
            ORDER BY completed_at LIMIT ${limit}`
        ),
      /** The user's face check waiting for its template, if any. */
      pendingTemplateOf: async (userId) =>
        /** @type {any} */ (
          (
            await tx`SELECT id, template_status FROM safety.face_checks
              WHERE user_id = ${userId} AND template_status IN ('pending', 'failed')
              ORDER BY completed_at DESC LIMIT 1`
          )[0]
        ) ?? null,
      insertTemplate: async ({ faceId, userId, at }) => {
        await tx`INSERT INTO safety.face_templates (face_id, user_id, created_at)
          VALUES (${faceId}, ${userId}, ${at}) ON CONFLICT DO NOTHING`;
      },
      templatesOf: async (userId) =>
        (await tx`SELECT face_id FROM safety.face_templates WHERE user_id = ${userId}`).map(
          (r) => /** @type {string} */ (r.faceId),
        ),
      // Phase 15A (ADR 0032): the biometric consent was withdrawn. The reference photo, face
      // checks, links and templates go; an approved review is marked withdrawn (kept as a
      // record). Returns what to delete outside the database.
      withdrawBiometrics: async (userId) => {
        const reference = await tx`DELETE FROM safety.reference_photos WHERE user_id = ${userId}
          RETURNING object_key`;
        const frames = await tx`DELETE FROM safety.face_checks WHERE user_id = ${userId}
          RETURNING frame_key`;
        await tx`DELETE FROM safety.face_links WHERE user_id = ${userId}`;
        const templates = await tx`DELETE FROM safety.face_templates WHERE user_id = ${userId}
          RETURNING face_id`;
        const reviews = await tx`UPDATE safety.verification_reviews SET status = 'withdrawn'
          WHERE user_id = ${userId} AND status = 'approved' RETURNING liveness_frame_key`;
        return {
          faceIds: templates.map((r) => /** @type {string} */ (r.faceId)),
          objectKeys: [
            ...reference.map((r) => r.objectKey),
            ...frames.map((r) => r.frameKey),
            ...reviews.map((r) => r.livenessFrameKey),
          ].filter(Boolean),
        };
      },
      removeTemplates: async (faceIds) => {
        if (faceIds.length > 0) {
          await tx`DELETE FROM safety.face_templates WHERE face_id = ANY(${faceIds})`;
        }
      },
      insertLink: async (l) => {
        await tx`INSERT INTO safety.face_links (token_hash, user_id, created_at, expires_at)
          VALUES (${l.tokenHash}, ${l.userId}, ${l.at}, ${l.expiresAt})`;
      },
      linkForUpdate: async (tokenHash) =>
        /** @type {any} */ (
          (await tx`SELECT * FROM safety.face_links WHERE token_hash = ${tokenHash} FOR UPDATE`)[0]
        ) ?? null,
      attachLink: async (tokenHash, faceCheckId) => {
        await tx`UPDATE safety.face_links SET face_check_id = ${faceCheckId} WHERE token_hash = ${tokenHash}`;
      },
      useLink: async (tokenHash, at) => {
        await tx`UPDATE safety.face_links SET used_at = ${at} WHERE token_hash = ${tokenHash}`;
      },
      purgeLinks: async (before) =>
        (await tx`DELETE FROM safety.face_links WHERE expires_at < ${before}`).count,
      // Phase 30 (A3): the colleges a moderator can confirm for a face account's student ID.
      colleges: async () =>
        /** @type {{ id: string, name: string }[]} */ (
          await tx`SELECT id, name FROM platform.colleges_v ORDER BY name, id LIMIT 2000`
        ),
      collegeName: async (collegeId) =>
        /** @type {string | null} */ (
          (await tx`SELECT name FROM platform.colleges_v WHERE id = ${collegeId}`)[0]?.name ?? null
        ),
      logPiiAccess: (/** @type {any} */ entry) => logPiiAccess(tx, entry),
    },
    erasure: {
      /** Everything of a deleted user except reports (moderation records) and active bans. */
      eraseUser: async (userId) => {
        const images = /** @type {any} */ (
          await tx`DELETE FROM safety.verification_reviews WHERE user_id = ${userId}
            RETURNING id_image_key, selfie_image_key, id_back_image_key, liveness_frame_key`
        );
        const others = (
          await tx`DELETE FROM safety.blocks WHERE blocker_id = ${userId} OR blocked_id = ${userId}
            RETURNING CASE WHEN blocker_id = ${userId} THEN blocked_id ELSE blocker_id END AS other_id`
        ).map((r) => /** @type {string} */ (r.otherId));
        await tx`DELETE FROM safety.photo_rejections WHERE user_id = ${userId}`;
        await tx`DELETE FROM safety.feature_restrictions WHERE user_id = ${userId}`;
        // Phase 15A, Stage 4: warnings, standing and verification requests of the user.
        await tx`DELETE FROM safety.warnings WHERE user_id = ${userId}`;
        await tx`DELETE FROM safety.reporter_standing WHERE user_id = ${userId}`;
        const requestFrames = await tx`DELETE FROM safety.verification_requests
          WHERE user_id = ${userId} RETURNING frame_key`;
        // Phase 15A: the reference photo, face checks (and any frame), links. Face templates go
        // too, unless a ban is active (kept for ban evasion while the ban lasts).
        const reference = await tx`DELETE FROM safety.reference_photos WHERE user_id = ${userId}
          RETURNING object_key`;
        const frames = await tx`DELETE FROM safety.face_checks WHERE user_id = ${userId}
          RETURNING frame_key`;
        await tx`DELETE FROM safety.face_links WHERE user_id = ${userId}`;
        const banned =
          (
            await tx`SELECT 1 FROM safety.bans WHERE user_id = ${userId} AND lifted_at IS NULL
              AND (expires_at IS NULL OR expires_at > now()) LIMIT 1`
          ).length > 0;
        const templates = banned
          ? []
          : (
              await tx`DELETE FROM safety.face_templates WHERE user_id = ${userId} RETURNING face_id`
            ).map((r) => /** @type {string} */ (r.faceId));
        return {
          others,
          faceIds: templates,
          imageKeys: [
            ...images.flatMap((/** @type {any} */ r) =>
              [r.idImageKey, r.selfieImageKey, r.idBackImageKey, r.livenessFrameKey].filter(
                Boolean,
              ),
            ),
            ...reference.map((r) => r.objectKey),
            ...frames.map((r) => r.frameKey).filter(Boolean),
            ...requestFrames.map((r) => r.frameKey).filter(Boolean),
          ],
        };
      },
    },
  };
}
