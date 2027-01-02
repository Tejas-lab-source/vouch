// @ts-check

/** @typedef {{ id: string, campusId: string, name: string, note: string, spot: string, icon: string, x: number, y: number, position: number, active: boolean, createdAt: Date, updatedAt: Date }} MeetPlaceRecord */
/** @typedef {{ id: string, conversationId: string, placeId: string, askedBy: string, askedTo: string, meetAt: Date, state: 'asked' | 'accepted' | 'declined' | 'cancelled' | 'replaced' | 'closed', createdAt: Date, updatedAt: Date }} MeetPlanRecord */

const PLACE = (/** @type {import('postgres').TransactionSql} */ tx) =>
  tx`id, campus_id, name, note, spot, icon, pin_x::float8 AS x, pin_y::float8 AS y, position,
    active, created_at, updated_at`;
const PLAN = (/** @type {import('postgres').TransactionSql} */ tx) =>
  tx`id, conversation_id, place_id, asked_by, asked_to, meet_at, state, created_at, updated_at`;

/**
 * Postgres stores of Meet here (Phase 34; role `vouch_chat`), bound to one transaction. No
 * location of any person is stored: places are staff-set public spots, statuses are words.
 * @param {import('postgres').TransactionSql} tx
 */
export function createMeetStores(tx) {
  /** @param {any[]} rows */
  const first = (rows) => rows[0] ?? null;
  return {
    meetPlaces: {
      /** Active places of a campus, in list order. @param {string} campusId @returns {Promise<MeetPlaceRecord[]>} */
      activeOn: async (campusId) =>
        /** @type {any} */ (
          await tx`SELECT ${PLACE(tx)} FROM chat.meet_places
            WHERE campus_id = ${campusId} AND active ORDER BY position, name LIMIT 50`
        ),
      /** @param {string} id @returns {Promise<MeetPlaceRecord | null>} */
      find: async (id) =>
        first(await tx`SELECT ${PLACE(tx)} FROM chat.meet_places WHERE id = ${id}`),
      /** Staff list. @param {string | null} campusId @param {{ position: number, name: string, id: string } | null} after @param {number} limit @returns {Promise<MeetPlaceRecord[]>} */
      list: async (campusId, after, limit) =>
        /** @type {any} */ (
          await tx`SELECT ${PLACE(tx)} FROM chat.meet_places
            WHERE true ${campusId ? tx`AND campus_id = ${campusId}` : tx``}
              ${after ? tx`AND (position, name, id) > (${after.position}, ${after.name}, ${after.id})` : tx``}
            ORDER BY position, name, id LIMIT ${limit}`
        ),
      /** @param {Omit<MeetPlaceRecord, 'createdAt'> & { createdAt?: Date }} p @returns {Promise<MeetPlaceRecord>} */
      upsert: async (p) =>
        first(
          await tx`INSERT INTO chat.meet_places
              (id, campus_id, name, note, spot, icon, pin_x, pin_y, position, active, created_at, updated_at)
            VALUES (${p.id}, ${p.campusId}, ${p.name}, ${p.note}, ${p.spot}, ${p.icon}, ${p.x}, ${p.y},
              ${p.position}, ${p.active}, ${p.updatedAt}, ${p.updatedAt})
            ON CONFLICT (id) DO UPDATE SET campus_id = EXCLUDED.campus_id, name = EXCLUDED.name,
              note = EXCLUDED.note, spot = EXCLUDED.spot, icon = EXCLUDED.icon,
              pin_x = EXCLUDED.pin_x, pin_y = EXCLUDED.pin_y, position = EXCLUDED.position,
              active = EXCLUDED.active, updated_at = EXCLUDED.updated_at
            RETURNING ${PLACE(tx)}`,
        ),
    },
    meetPlans: {
      /** The open plan (asked or accepted), locked. @param {string} conversationId @returns {Promise<MeetPlanRecord | null>} */
      openForUpdate: async (conversationId) =>
        first(
          await tx`SELECT ${PLAN(tx)} FROM chat.meet_plans
            WHERE conversation_id = ${conversationId} AND state IN ('asked', 'accepted') FOR UPDATE`,
        ),
      /** The newest plan, open or not. @param {string} conversationId @returns {Promise<MeetPlanRecord | null>} */
      latest: async (conversationId) =>
        first(
          await tx`SELECT ${PLAN(tx)} FROM chat.meet_plans WHERE conversation_id = ${conversationId}
            ORDER BY created_at DESC LIMIT 1`,
        ),
      /** @param {string} id @returns {Promise<MeetPlanRecord | null>} */
      findForUpdate: async (id) =>
        first(await tx`SELECT ${PLAN(tx)} FROM chat.meet_plans WHERE id = ${id} FOR UPDATE`),
      /** @param {Omit<MeetPlanRecord, 'updatedAt'>} p */
      insert: async (p) => {
        await tx`INSERT INTO chat.meet_plans
            (id, conversation_id, place_id, asked_by, asked_to, meet_at, state, created_at, updated_at)
          VALUES (${p.id}, ${p.conversationId}, ${p.placeId}, ${p.askedBy}, ${p.askedTo}, ${p.meetAt},
            ${p.state}, ${p.createdAt}, ${p.createdAt})`;
      },
      /** @param {string} id @param {MeetPlanRecord['state']} state @param {Date} at */
      setState: async (id, state, at) => {
        await tx`UPDATE chat.meet_plans SET state = ${state}, updated_at = ${at} WHERE id = ${id}`;
      },
      /** Closes the open plan of a conversation (block, unmatch, ban, deletion). @param {string} conversationId @param {Date} at */
      closeOpen: async (conversationId, at) =>
        first(
          await tx`UPDATE chat.meet_plans SET state = 'closed', updated_at = ${at}
            WHERE conversation_id = ${conversationId} AND state IN ('asked', 'accepted')
            RETURNING ${PLAN(tx)}`,
        ),
      /** Asks a person made since a time (rate limit backstop). @param {string} userId @param {Date} since */
      countAsksSince: async (userId, since) =>
        Number(
          (
            await tx`SELECT count(*)::int AS n FROM chat.meet_plans
              WHERE asked_by = ${userId} AND created_at >= ${since}`
          )[0]?.n ?? 0,
        ),
      /** Plans of conversations closed before the cutoff (chat retention). @param {Date} olderThan @param {number} limit */
      purgeClosed: async (olderThan, limit) =>
        (
          await tx`DELETE FROM chat.meet_plans WHERE id IN (
              SELECT p.id FROM chat.meet_plans p JOIN chat.conversations c ON c.id = p.conversation_id
              WHERE c.closed_at < ${olderThan} LIMIT ${limit})`
        ).count,
    },
    meetStatuses: {
      /** @param {string} planId @returns {Promise<Map<string, 'on_the_way' | 'here'>>} */
      of: async (planId) =>
        new Map(
          /** @type {any[]} */ (
            await tx`SELECT user_id, status FROM chat.meet_statuses WHERE plan_id = ${planId}`
          ).map((r) => [/** @type {string} */ (r.userId), r.status]),
        ),
      /** Only the caller's own row is ever written. @param {string} planId @param {string} userId @param {'on_the_way' | 'here'} status @param {Date} at */
      set: async (planId, userId, status, at) => {
        await tx`INSERT INTO chat.meet_statuses (plan_id, user_id, status, updated_at)
          VALUES (${planId}, ${userId}, ${status}, ${at})
          ON CONFLICT (plan_id, user_id) DO UPDATE SET status = EXCLUDED.status,
            updated_at = EXCLUDED.updated_at`;
      },
      /** @param {string} planId */
      clear: async (planId) => {
        await tx`DELETE FROM chat.meet_statuses WHERE plan_id = ${planId}`;
      },
      /**
       * Nightly: statuses of plans that are over (closed, or 2 hours past the meeting time).
       * @param {Date} now
       */
      purgeOver: async (now) =>
        (
          await tx`DELETE FROM chat.meet_statuses s USING chat.meet_plans p
            WHERE p.id = s.plan_id
              AND (p.state NOT IN ('asked', 'accepted') OR p.meet_at < ${now}::timestamptz - interval '2 hours')`
        ).count,
    },
  };
}
