// @ts-check

/** @typedef {{ id: string, conversationId: string, game: string, intensity: 'chill' | 'flirty', deck: 'general' | 'campus', lang: 'en' | 'hi' | 'hinglish', inviterId: string, inviteeId: string, status: 'invited' | 'active' | 'ended' | 'declined' | 'expired', state: Record<string, any>, hidden: Record<string, any>, endedReason: string | null, roundsDone: number, createdAt: Date, expiresAt: Date | null, acceptedAt: Date | null, updatedAt: Date, endedAt: Date | null }} GameRecord */

const GAME = (/** @type {import('postgres').TransactionSql} */ tx) =>
  tx`id, conversation_id, game, intensity, deck, lang, inviter_id, invitee_id, status, state, hidden,
    ended_reason, rounds_done, created_at, expires_at, accepted_at, updated_at, ended_at`;
const PROMPT = (/** @type {import('postgres').TransactionSql} */ tx) =>
  tx`id, seed_key, game, kind, intensity, deck, lang, college_id, text, options, status, version,
    shown, skipped, created_at, updated_at`;

/**
 * Postgres stores of chat games (role `vouch_chat`), bound to one transaction.
 * @param {import('postgres').TransactionSql} tx
 */
export function createGameStores(tx) {
  /** @param {any[]} rows */
  const first = (rows) => rows[0] ?? null;
  return {
    games: {
      /** @param {Omit<GameRecord, 'updatedAt' | 'endedAt' | 'acceptedAt' | 'endedReason' | 'roundsDone'>} g */
      insert: async (g) => {
        await tx`INSERT INTO chat.games (id, conversation_id, game, intensity, deck, lang, inviter_id,
            invitee_id, status, state, hidden, created_at, expires_at, updated_at)
          VALUES (${g.id}, ${g.conversationId}, ${g.game}, ${g.intensity}, ${g.deck}, ${g.lang},
            ${g.inviterId}, ${g.inviteeId}, ${g.status}, ${tx.json(g.state)}, ${tx.json(g.hidden)},
            ${g.createdAt}, ${g.expiresAt}, ${g.createdAt})`;
      },
      /** The conversation's open game, locked. @param {string} conversationId @returns {Promise<GameRecord | null>} */
      openForUpdate: async (conversationId) =>
        first(
          await tx`SELECT ${GAME(tx)} FROM chat.games
            WHERE conversation_id = ${conversationId} AND status IN ('invited', 'active') FOR UPDATE`,
        ),
      /** @param {string} conversationId @returns {Promise<GameRecord | null>} */
      open: async (conversationId) =>
        first(
          await tx`SELECT ${GAME(tx)} FROM chat.games
            WHERE conversation_id = ${conversationId} AND status IN ('invited', 'active')`,
        ),
      /** The newest game, open or not (so a decline shows once). @param {string} conversationId @returns {Promise<GameRecord | null>} */
      latest: async (conversationId) =>
        first(
          await tx`SELECT ${GAME(tx)} FROM chat.games WHERE conversation_id = ${conversationId}
            ORDER BY created_at DESC LIMIT 1`,
        ),
      /** @param {string} conversationId @param {Date} since */
      countInvitesSince: async (conversationId, since) =>
        Number(
          (
            await tx`SELECT count(*)::int AS n FROM chat.games
              WHERE conversation_id = ${conversationId} AND created_at >= ${since}`
          )[0]?.n ?? 0,
        ),
      /**
       * @param {string} id
       * @param {{ status: GameRecord['status'], state: Record<string, any>, hidden: Record<string, any>, roundsDone?: number, endedReason?: string | null, expiresAt?: Date | null, acceptedAt?: Date | null, endedAt?: Date | null, at: Date }} p
       */
      save: async (id, p) => {
        await tx`UPDATE chat.games SET status = ${p.status}, state = ${tx.json(p.state)},
            hidden = ${tx.json(p.hidden)}, rounds_done = coalesce(${p.roundsDone ?? null}, rounds_done),
            ended_reason = ${p.endedReason ?? null}, expires_at = ${p.expiresAt ?? null},
            accepted_at = coalesce(${p.acceptedAt ?? null}, accepted_at), ended_at = ${p.endedAt ?? null},
            updated_at = ${p.at}
          WHERE id = ${id}`;
      },
      /** Invites past their time, locked and returned. @param {Date} now @param {number} limit @returns {Promise<GameRecord[]>} */
      lapsedInvites: async (now, limit) =>
        /** @type {any} */ (
          await tx`SELECT ${GAME(tx)} FROM chat.games WHERE status = 'invited' AND expires_at <= ${now}
            ORDER BY expires_at LIMIT ${limit} FOR UPDATE SKIP LOCKED`
        ),
      /** Active games nobody touched since `before`. @param {Date} before @param {number} limit @returns {Promise<GameRecord[]>} */
      idleActive: async (before, limit) =>
        /** @type {any} */ (
          await tx`SELECT ${GAME(tx)} FROM chat.games WHERE status = 'active' AND updated_at <= ${before}
            ORDER BY updated_at LIMIT ${limit} FOR UPDATE SKIP LOCKED`
        ),
      /** Ends the open game of a conversation that closed; hidden state is emptied. @param {string} conversationId @param {Date} at @returns {Promise<GameRecord | null>} */
      closeOpen: async (conversationId, at) =>
        first(
          await tx`UPDATE chat.games SET status = 'ended', ended_reason = 'closed', hidden = '{}'::jsonb,
              ended_at = ${at}, updated_at = ${at}
            WHERE conversation_id = ${conversationId} AND status IN ('invited', 'active')
            RETURNING ${GAME(tx)}`,
        ),
      /** Erasure of a deleted user's games. @param {string} userId */
      removeForUser: async (userId) =>
        (await tx`DELETE FROM chat.games WHERE inviter_id = ${userId} OR invitee_id = ${userId}`)
          .count,
      /** Games of closed conversations follow the messages' retention. @param {Date} olderThan @param {number} limit */
      purgeClosed: async (olderThan, limit) =>
        (
          await tx`DELETE FROM chat.games WHERE id IN (
              SELECT g.id FROM chat.games g JOIN chat.conversations c ON c.id = g.conversation_id
              WHERE c.closed_at < ${olderThan} LIMIT ${limit})`
        ).count,
      /** Counts of games by game and status, for the metrics gauges. */
      countsByStatus: async () =>
        /** @type {{ game: string, status: string, endedReason: string | null, n: number }[]} */ (
          /** @type {any} */ (
            await tx`SELECT game, status, ended_reason, count(*)::int AS n FROM chat.games
              GROUP BY game, status, ended_reason`
          )
        ),
    },
    gameSettings: {
      /** @param {readonly string[]} userIds @returns {Promise<Map<string, { flirty: boolean, nudges: boolean }>>} */
      get: async (userIds) => {
        const rows = /** @type {any[]} */ (
          userIds.length === 0
            ? []
            : await tx`SELECT user_id, flirty, nudges FROM chat.game_settings WHERE user_id = ANY(${userIds})`
        );
        return new Map(rows.map((r) => [r.userId, { flirty: r.flirty, nudges: r.nudges }]));
      },
      /** @param {string} userId @param {{ flirty: boolean, nudges: boolean }} s @param {Date} at */
      put: async (userId, s, at) => {
        await tx`INSERT INTO chat.game_settings (user_id, flirty, nudges, updated_at)
          VALUES (${userId}, ${s.flirty}, ${s.nudges}, ${at})
          ON CONFLICT (user_id) DO UPDATE SET flirty = EXCLUDED.flirty, nudges = EXCLUDED.nudges,
            updated_at = EXCLUDED.updated_at`;
      },
      /** @param {string} userId */
      remove: async (userId) =>
        (await tx`DELETE FROM chat.game_settings WHERE user_id = ${userId}`).count,
    },
    gamePrompts: {
      /** Seeded rows missing from the table are inserted; existing and retired ones are left alone. @param {{ id: string, seedKey: string, game: string, kind: string, intensity: string, deck: string, lang: string, text: string, options: string[] | null }[]} rows */
      seed: async (rows) => {
        let inserted = 0;
        for (let i = 0; i < rows.length; i += 500) {
          const chunk = rows.slice(i, i + 500).map((r) => ({
            ...r,
            // A jsonb array, not a JSON string: JSON.stringify here was encoded a second time and
            // stored a string scalar, which broke the admin list (500) and pair/quiz cards (Phase 27).
            options: r.options ? tx.json(r.options) : null,
          }));
          inserted += (
            await tx`INSERT INTO chat.game_prompts ${tx(chunk, 'id', 'seedKey', 'game', 'kind', 'intensity', 'deck', 'lang', 'text', 'options')}
              ON CONFLICT (seed_key) WHERE seed_key IS NOT NULL DO NOTHING`
          ).count;
        }
        return inserted;
      },
      seededCount: async () =>
        Number(
          (await tx`SELECT count(*)::int AS n FROM chat.game_prompts WHERE seed_key IS NOT NULL`)[0]
            ?.n ?? 0,
        ),
      /**
       * The active prompts a game may draw from: this deck and, for Campus, the general deck to top up.
       * @param {{ game: string, intensity: string, lang: string, collegeId: string | null, campus: boolean }} q
       * @returns {Promise<{ id: string, kind: string, deck: string, collegeId: string | null, text: string, options: string[] | null }[]>}
       */
      pool: async (q) =>
        /** @type {any} */ (
          await tx`SELECT id, kind, deck, college_id, text, options FROM chat.game_prompts
            WHERE status = 'active' AND game = ${q.game} AND intensity = ${q.intensity} AND lang = ${q.lang}
              AND (deck = 'general' OR (${q.campus} AND deck = 'campus'
                AND (college_id IS NULL OR college_id = ${q.collegeId})))
            ORDER BY id`
        ),
      /** @param {readonly string[]} shownIds @param {readonly string[]} skippedIds */
      bump: async (shownIds, skippedIds) => {
        if (shownIds.length > 0)
          await tx`UPDATE chat.game_prompts SET shown = shown + 1 WHERE id = ANY(${shownIds})`;
        if (skippedIds.length > 0)
          await tx`UPDATE chat.game_prompts SET skipped = skipped + 1 WHERE id = ANY(${skippedIds})`;
      },
      /** @param {string} id */
      get: async (id) =>
        first(await tx`SELECT ${PROMPT(tx)} FROM chat.game_prompts WHERE id = ${id}`),
      /** @param {string} id */
      getForUpdate: async (id) =>
        first(await tx`SELECT ${PROMPT(tx)} FROM chat.game_prompts WHERE id = ${id} FOR UPDATE`),
      /** @param {{ id: string, game: string, kind: string, intensity: string, deck: string, lang: string, collegeId: string | null, text: string, options: string[] | null, createdBy: string | null, at: Date }} p */
      insert: async (p) => {
        await tx`INSERT INTO chat.game_prompts (id, game, kind, intensity, deck, lang, college_id, text,
            options, created_by, created_at, updated_at)
          VALUES (${p.id}, ${p.game}, ${p.kind}, ${p.intensity}, ${p.deck}, ${p.lang}, ${p.collegeId},
            ${p.text}, ${p.options ? tx.json(p.options) : null}, ${p.createdBy}, ${p.at}, ${p.at})`;
      },
      /** @param {string} id @param {{ game: string, kind: string, intensity: string, deck: string, lang: string, collegeId: string | null, text: string, options: string[] | null, at: Date }} p */
      update: async (id, p) => {
        await tx`UPDATE chat.game_prompts SET game = ${p.game}, kind = ${p.kind}, intensity = ${p.intensity},
            deck = ${p.deck}, lang = ${p.lang}, college_id = ${p.collegeId}, text = ${p.text},
            options = ${p.options ? tx.json(p.options) : null}, version = version + 1, updated_at = ${p.at}
          WHERE id = ${id}`;
      },
      /** @param {string} id @param {Date} at */
      retire: async (id, at) => {
        await tx`UPDATE chat.game_prompts SET status = 'retired', updated_at = ${at} WHERE id = ${id}`;
      },
      /** @param {{ game?: string, deck?: string, lang?: string, status: string, sort: 'newest' | 'skipped', after: { key: string, id: string } | null, limit: number }} q */
      list: async (q) =>
        /** @type {any[]} */ (
          await tx`SELECT ${PROMPT(tx)}, CASE WHEN shown > 0 THEN skipped::float / shown ELSE 0 END AS skip_rate
            FROM chat.game_prompts
            WHERE status = ${q.status}
              ${q.game ? tx`AND game = ${q.game}` : tx``}
              ${q.deck ? tx`AND deck = ${q.deck}` : tx``}
              ${q.lang ? tx`AND lang = ${q.lang}` : tx``}
              ${q.after ? (q.sort === 'skipped' ? tx`AND (skipped, id) < (${Number(q.after.key)}, ${q.after.id})` : tx`AND (updated_at, id) < (${new Date(q.after.key)}, ${q.after.id})`) : tx``}
            ORDER BY ${q.sort === 'skipped' ? tx`skipped DESC, id DESC` : tx`updated_at DESC, id DESC`}
            LIMIT ${q.limit}`
        ),
    },
    gameNudges: {
      /** Quiet conversations with no messages and no game since the cutoffs. @param {{ newMatchBefore: Date, inactiveBefore: Date, limit: number }} q */
      candidates: async (q) =>
        /** @type {{ id: string, userLow: string, userHigh: string, kind: 'new_match' | 'inactive' }[]} */ (
          /** @type {any} */ (
            await tx`SELECT c.id, c.user_low, c.user_high,
                CASE WHEN c.last_seq = 0 THEN 'new_match' ELSE 'inactive' END AS kind
              FROM chat.conversations c
              WHERE c.closed_at IS NULL
                AND (
                  (c.last_seq = 0 AND c.created_at <= ${q.newMatchBefore})
                  OR (c.last_seq > 0 AND coalesce(
                    (SELECT m.created_at FROM chat.messages m WHERE m.conversation_id = c.id AND m.seq = c.last_seq),
                    c.created_at) <= ${q.inactiveBefore})
                )
                AND NOT EXISTS (SELECT 1 FROM chat.games g WHERE g.conversation_id = c.id AND g.created_at >= ${q.inactiveBefore})
              ORDER BY c.created_at
              LIMIT ${q.limit}`
          )
        ),
      /** @param {string} conversationId @param {Date} since */
      countForConversation: async (conversationId, since) =>
        Number(
          (
            await tx`SELECT count(*)::int AS n FROM chat.game_nudges
              WHERE conversation_id = ${conversationId} AND sent_at >= ${since}`
          )[0]?.n ?? 0,
        ),
      /** @param {string} userId @param {Date} since */
      countForUser: async (userId, since) =>
        Number(
          (
            await tx`SELECT count(*)::int AS n FROM chat.game_nudges
              WHERE user_id = ${userId} AND sent_at >= ${since}`
          )[0]?.n ?? 0,
        ),
      /** @param {{ id: string, conversationId: string, userId: string, kind: string, at: Date }} n */
      insert: async (n) => {
        await tx`INSERT INTO chat.game_nudges (id, conversation_id, user_id, kind, sent_at)
          VALUES (${n.id}, ${n.conversationId}, ${n.userId}, ${n.kind}, ${n.at})`;
      },
      /** @param {string} userId */
      removeForUser: async (userId) =>
        (await tx`DELETE FROM chat.game_nudges WHERE user_id = ${userId}`).count,
    },
  };
}
