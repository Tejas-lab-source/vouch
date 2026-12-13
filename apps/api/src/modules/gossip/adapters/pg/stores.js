// @ts-check

/**
 * Postgres stores of gossip (role `vouch_gossip`), bound to one transaction.
 *
 * `author_id` is read only by: the author's own list (`mine`), the moderation pipeline
 * (`authorOf`, `byAuthor...`), the feed filter that drops authors the viewer blocked (the ids
 * stay inside the module and are removed before anything is returned), the audited admin
 * reveal and the lawful export (ADR 0072).
 * @param {import('postgres').TransactionSql} tx
 */
export function createGossipStores(tx) {
  /** @param {any} rows @returns {any[]} */
  const rowsOf = (rows) => rows;

  const POST_COLUMNS = tx`id, college_id, author_id, nickname, body, status, category, detail,
    urgent, hidden, hidden_reason, layer1_ok, layer1b_ok, layer2_ok, checked_version, legal_hold,
    approved_by, review_note, created_at, live_at, expires_at, decided_at, deleted_at,
    purge_after, reviewed_at`;

  return {
    posts: {
      /** @param {any} p */
      insert: async (p) => {
        await tx`INSERT INTO gossip.posts (id, college_id, campus_id, author_id, nickname, body,
            status, category, detail, urgent, layer1_ok, layer1b_ok, checked_version, legal_hold,
            created_at, decided_at, purge_after)
          VALUES (${p.id}, ${p.collegeId}, ${p.campusId ?? null}, ${p.authorId}, ${p.nickname}, ${p.body}, ${p.status},
            ${p.category ?? null}, ${p.detail ?? null}, ${p.urgent ?? false}, ${p.layer1Ok},
            ${p.layer1bOk}, ${p.checkedVersion ?? null}, ${p.legalHold ?? false}, ${p.createdAt},
            ${p.decidedAt ?? null}, ${p.purgeAfter ?? null})`;
      },
      /** @param {string} id */
      find: async (id) =>
        /** @type {any} */ (
          (await tx`SELECT ${POST_COLUMNS} FROM gossip.posts WHERE id = ${id}`)[0] ?? null
        ),
      /** @param {string} id */
      findForUpdate: async (id) =>
        /** @type {any} */ (
          (await tx`SELECT ${POST_COLUMNS} FROM gossip.posts WHERE id = ${id} FOR UPDATE`)[0] ??
            null
        ),
      /**
       * Posts by the author since a moment: how many, and when the last one was made. Every
       * attempt counts, blocked ones too, so the daily cap cannot be probed around.
       * @param {string} authorId @param {Date} since
       */
      activitySince: async (authorId, since) => {
        const [row] = await tx`SELECT count(*)::int AS n, max(created_at) AS last
          FROM gossip.posts WHERE author_id = ${authorId} AND created_at > ${since}`;
        return /** @type {{ n: number, last: Date | null }} */ (/** @type {any} */ (row));
      },
      /**
       * Blocked posts of the author since a moment that count towards the repeat-offender
       * restriction. Identity blocks (a person fixing a phone number) and the two support
       * categories (a person in distress) do not count (ADR 0075).
       * @param {string} authorId @param {Date} since
       */
      blockedSince: async (authorId, since) => {
        const [row] = await tx`SELECT count(*)::int AS n FROM gossip.posts
          WHERE author_id = ${authorId} AND status = 'blocked' AND created_at > ${since}
            AND category NOT IN ('identity', 'self_harm', 'sexual_violence')`;
        return /** @type {number} */ (/** @type {any} */ (row)?.n ?? 0);
      },
      /**
       * Update of the outcome of the checks.
       * @param {string} id @param {any} f
       */
      setOutcome: async (id, f) => {
        await tx`UPDATE gossip.posts SET
            status = ${f.status}, category = ${f.category ?? null}, detail = ${f.detail ?? null},
            urgent = ${f.urgent ?? false},
            layer1_ok = ${f.layer1Ok}, layer1b_ok = ${f.layer1bOk}, layer2_ok = ${f.layer2Ok},
            checked_version = ${f.checkedVersion ?? null},
            legal_hold = legal_hold OR ${f.legalHold ?? false},
            decided_at = ${f.at}, purge_after = ${f.purgeAfter ?? null}
          WHERE id = ${id} AND status = 'pending'`;
      },
      /**
       * The only statement that makes a post live. The table's check refuses it unless every
       * layer passed or `approvedBy` is set (ADR 0073).
       * @param {string} id @param {{ at: Date, expiresAt: Date, approvedBy: string | null, layer2Ok: boolean, version: number | null, note?: string | null, from: readonly string[] }} f
       */
      makeLive: async (id, f) =>
        (
          await tx`UPDATE gossip.posts SET status = 'live', live_at = ${f.at},
              expires_at = ${f.expiresAt}, hidden = false, hidden_reason = NULL,
              layer2_ok = layer2_ok OR ${f.layer2Ok},
              checked_version = COALESCE(${f.version}, checked_version),
              approved_by = ${f.approvedBy}, review_note = ${f.note ?? null},
              decided_at = ${f.at}, category = NULL, detail = NULL, urgent = false,
              purge_after = NULL
            WHERE id = ${id} AND status = ANY(${[...f.from]}::text[])`
        ).count === 1,
      /**
       * A staff decision on a post that is not live: reject (blocked) or remove.
       * @param {string} id @param {{ status: 'blocked' | 'removed', at: Date, note: string, by: string, purgeAfter: Date | null, legalHold?: boolean, category?: string }} f
       */
      setStaffOutcome: async (id, f) =>
        (
          await tx`UPDATE gossip.posts SET status = ${f.status}, decided_at = ${f.at},
              review_note = ${f.note}, approved_by = NULL, hidden = false, hidden_reason = NULL,
              purge_after = ${f.purgeAfter}, legal_hold = legal_hold OR ${f.legalHold ?? false},
              category = COALESCE(${f.category ?? null}, category, 'removed'),
              reviewed_at = ${f.at}
            WHERE id = ${id}`
        ).count === 1,
      /** Clears a hide after review: the reports before this moment no longer count. @param {string} id @param {Date} at @param {string} note */
      clearHidden: async (id, at, note) =>
        (
          await tx`UPDATE gossip.posts SET hidden = false, hidden_reason = NULL, reviewed_at = ${at},
              review_note = ${note}, decided_at = ${at}
            WHERE id = ${id} AND status = 'live'`
        ).count === 1,
      /** @param {string} id @param {'reports' | 'restriction' | 'rescan' | 'staff'} reason */
      hide: async (id, reason) =>
        (
          await tx`UPDATE gossip.posts SET hidden = true, hidden_reason = ${reason}
            WHERE id = ${id} AND status = 'live' AND NOT hidden`
        ).count === 1,
      /** @param {string} id @param {boolean} hold */
      setLegalHold: async (id, hold) => {
        await tx`UPDATE gossip.posts SET legal_hold = ${hold},
            purge_after = CASE WHEN ${hold}::boolean THEN NULL ELSE purge_after END WHERE id = ${id}`;
      },
      /**
       * The author deletes their own post. A post that was reported is kept for the legal period
       * instead of the normal one (ADR 0076).
       * @param {string} id @param {Date} at @param {Date | null} purgeAfter @param {Date | null} reportedPurgeAfter
       */
      markDeleted: async (id, at, purgeAfter, reportedPurgeAfter) => {
        await tx`UPDATE gossip.posts SET status = 'deleted', deleted_at = ${at},
            hidden = false, hidden_reason = NULL,
            purge_after = CASE WHEN legal_hold THEN NULL
              WHEN EXISTS (SELECT 1 FROM gossip.reports r WHERE r.post_id = gossip.posts.id)
                THEN ${reportedPurgeAfter}::timestamptz ELSE ${purgeAfter}::timestamptz END
          WHERE id = ${id} AND status NOT IN ('deleted', 'removed')`;
      },
      /** Serialises one author's posting (daily cap and cooldown). @param {string} authorId */
      lockAuthor: async (authorId) => {
        await tx`SELECT pg_advisory_xact_lock(hashtextextended(${'gossip:author:' + authorId}, 0))`;
      },
      /** @param {string} authorId @param {string | null} cursorAt @param {string | null} cursorId @param {number} limit */
      mine: async (authorId, cursorAt, cursorId, limit) =>
        rowsOf(
          await tx`SELECT id, nickname, body, status, category, detail, hidden, created_at,
              expires_at
            FROM gossip.posts
            WHERE author_id = ${authorId} AND status <> 'deleted'
              AND (${cursorAt}::timestamptz IS NULL
                OR (created_at, id) < (${cursorAt}::timestamptz, ${cursorId}::uuid))
            ORDER BY created_at DESC, id DESC LIMIT ${limit}`,
        ),
      /**
       * Live posts of a college for the Gossip tab, newest first. The author id stays in the
       * row only so the caller can drop blocked authors; it never leaves the module.
       * Phase 26: `campusId` keeps posts of that campus and those without one (College Hub).
       * @param {{ collegeId: string, campusId?: string | null, viewerId: string, now: Date, cursorAt: string | null, cursorId: string | null, limit: number }} q
       */
      feed: async (q) =>
        rowsOf(
          await tx`SELECT p.id, p.author_id, p.nickname, p.body, p.live_at
            FROM gossip.posts p
            WHERE p.college_id = ${q.collegeId} AND p.status = 'live' AND NOT p.hidden
              AND (${q.campusId ?? null}::uuid IS NULL OR p.campus_id IS NULL
                OR p.campus_id = ${q.campusId ?? null}::uuid)
              AND p.expires_at > ${q.now}
              AND NOT EXISTS (SELECT 1 FROM gossip.reports r
                WHERE r.post_id = p.id AND r.reporter_id = ${q.viewerId})
              AND (${q.cursorAt}::timestamptz IS NULL
                OR (p.live_at, p.id) < (${q.cursorAt}::timestamptz, ${q.cursorId}::uuid))
            ORDER BY p.live_at DESC, p.id DESC LIMIT ${q.limit}`,
        ),
      /**
       * Candidates for the club feed: live for at least `delay`, newest first, by unique
       * reactors in SQL so the caller only damps by age.
       * @param {{ collegeId: string, viewerId: string, now: Date, olderThan: Date, limit: number }} q
       */
      feedCandidates: async (q) =>
        rowsOf(
          await tx`SELECT p.id, p.author_id, p.nickname, p.body, p.live_at,
              (SELECT count(*)::int FROM gossip.reactions x WHERE x.post_id = p.id) AS reactors
            FROM gossip.posts p
            WHERE p.college_id = ${q.collegeId} AND p.status = 'live' AND NOT p.hidden
              AND p.expires_at > ${q.now} AND p.live_at <= ${q.olderThan}
              AND NOT EXISTS (SELECT 1 FROM gossip.reports r
                WHERE r.post_id = p.id AND r.reporter_id = ${q.viewerId})
            ORDER BY p.live_at DESC, p.id DESC LIMIT ${q.limit}`,
        ),
      /** @param {string} id @param {string} collegeId @param {Date} now */
      findLive: async (id, collegeId, now) =>
        /** @type {any} */ (
          (
            await tx`SELECT id, author_id, nickname, body, live_at FROM gossip.posts
              WHERE id = ${id} AND college_id = ${collegeId} AND status = 'live' AND NOT hidden
                AND expires_at > ${now}`
          )[0] ?? null
        ),
      /**
       * Staff queues. `held`: waiting for a person. `urgent`: threats (blocked and held).
       * `reported`: live posts with reports, hidden ones first.
       * @param {'held' | 'urgent' | 'reported'} queue @param {string | null} cursorAt @param {string | null} cursorId @param {number} limit
       */
      queue: async (queue, cursorAt, cursorId, limit) => {
        const where =
          queue === 'held'
            ? tx`p.status = 'held'`
            : queue === 'urgent'
              ? tx`p.urgent AND p.status IN ('blocked', 'held') AND p.reviewed_at IS NULL`
              : tx`p.status = 'live' AND (p.hidden OR EXISTS (SELECT 1 FROM gossip.reports r
                  WHERE r.post_id = p.id AND (p.reviewed_at IS NULL OR r.created_at > p.reviewed_at)))`;
        return rowsOf(
          await tx`SELECT p.id, p.college_id, p.nickname, p.body, p.status, p.category, p.detail,
              p.urgent, p.hidden, p.hidden_reason, p.legal_hold, p.review_note, p.created_at,
              p.live_at, p.decided_at,
              (SELECT count(*)::int FROM gossip.reports r WHERE r.post_id = p.id
                AND (p.reviewed_at IS NULL OR r.created_at > p.reviewed_at)) AS report_count,
              (SELECT COALESCE(sum(r.weight), 0)::float FROM gossip.reports r WHERE r.post_id = p.id
                AND (p.reviewed_at IS NULL OR r.created_at > p.reviewed_at)) AS report_weight
            FROM gossip.posts p
            WHERE ${where}
              AND (${cursorAt}::timestamptz IS NULL
                OR (p.created_at, p.id) > (${cursorAt}::timestamptz, ${cursorId}::uuid))
            ORDER BY p.created_at, p.id LIMIT ${limit}`,
        );
      },
      /**
       * Posts a person has decided on, for the beta corpus export (ADR 0079). Never the author, the
       * id or a time more exact than the month; posts under a legal hold are left out. Random order.
       * @param {number} limit
       */
      corpusRows: async (limit) =>
        rowsOf(
          await tx`SELECT p.college_id, p.body, (p.approved_by IS NOT NULL) AS approved,
              p.category, to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month
            FROM gossip.posts p
            WHERE NOT p.legal_hold
              AND (p.approved_by IS NOT NULL
                OR (p.status IN ('blocked', 'removed') AND p.reviewed_at IS NOT NULL))
            ORDER BY md5(p.id::text) LIMIT ${limit}`,
        ),
      /** Held or blocked posts no person has decided yet (not exportable: no label). */
      corpusUndecided: async () =>
        /** @type {number} */ (
          /** @type {any} */ (
            (
              await tx`SELECT count(*)::int AS n FROM gossip.posts
                WHERE NOT legal_hold AND approved_by IS NULL
                  AND status IN ('held', 'blocked') AND reviewed_at IS NULL`
            )[0]
          ).n
        ),
      /** One post with its report numbers, for staff. @param {string} id */
      staffView: async (id) =>
        /** @type {any} */ (
          (
            await tx`SELECT p.id, p.college_id, p.nickname, p.body, p.status, p.category, p.detail,
              p.urgent, p.hidden, p.hidden_reason, p.legal_hold, p.review_note, p.created_at,
              p.live_at, p.decided_at,
              (SELECT count(*)::int FROM gossip.reports r WHERE r.post_id = p.id
                AND (p.reviewed_at IS NULL OR r.created_at > p.reviewed_at)) AS report_count,
              (SELECT COALESCE(sum(r.weight), 0)::float FROM gossip.reports r WHERE r.post_id = p.id
                AND (p.reviewed_at IS NULL OR r.created_at > p.reviewed_at)) AS report_weight
            FROM gossip.posts p WHERE p.id = ${id}`
          )[0] ?? null
        ),
      /**
       * Live posts past their end become expired. Reported posts are kept for the legal period.
       * @param {Date} now @param {Date} purgeAfter @param {Date} reportedPurgeAfter
       */
      expireDue: async (now, purgeAfter, reportedPurgeAfter) =>
        (
          await tx`UPDATE gossip.posts SET status = 'expired', hidden = false, hidden_reason = NULL,
              purge_after = CASE WHEN legal_hold THEN NULL
                WHEN EXISTS (SELECT 1 FROM gossip.reports r WHERE r.post_id = gossip.posts.id)
                  THEN ${reportedPurgeAfter}::timestamptz ELSE ${purgeAfter}::timestamptz END
            WHERE status = 'live' AND expires_at <= ${now}`
        ).count,
      /** @param {Date} before @param {number} limit */
      stalePending: async (before, limit) =>
        rowsOf(
          await tx`SELECT id FROM gossip.posts WHERE status = 'pending' AND created_at < ${before}
            ORDER BY created_at LIMIT ${limit}`,
        ),
      /** Hard-deletes what is due and not under a hold. @param {Date} now */
      purgeDue: async (now) =>
        (
          await tx`DELETE FROM gossip.posts
            WHERE purge_after IS NOT NULL AND purge_after <= ${now} AND NOT legal_hold`
        ).count,
      /** Live and pending posts not yet checked against `version`. @param {number} version @param {string | null} afterId @param {number} limit */
      toRescan: async (version, afterId, limit) =>
        rowsOf(
          await tx`SELECT id, college_id, body, status FROM gossip.posts
            WHERE status IN ('live', 'pending')
              AND (checked_version IS NULL OR checked_version < ${version})
              AND (${afterId}::uuid IS NULL OR id > ${afterId}::uuid)
            ORDER BY id LIMIT ${limit}`,
        ),
      /** @param {string} id @param {number} version */
      setChecked: async (id, version) => {
        await tx`UPDATE gossip.posts SET checked_version = ${version} WHERE id = ${id}`;
      },
      /** The author of a post, for staff actions that must not show them. @param {string} id */
      authorOf: async (id) =>
        /** @type {string | null} */ (
          /** @type {any} */ ((await tx`SELECT author_id FROM gossip.posts WHERE id = ${id}`)[0])
            ?.authorId ?? null
        ),
      /** @param {string} authorId @param {'restriction'} reason */
      hideByAuthor: async (authorId, reason) =>
        (
          await tx`UPDATE gossip.posts SET hidden = true, hidden_reason = ${reason}
            WHERE author_id = ${authorId} AND status = 'live' AND NOT hidden`
        ).count,
      /** @param {string} authorId */
      unhideByAuthor: async (authorId) =>
        (
          await tx`UPDATE gossip.posts SET hidden = false, hidden_reason = NULL
            WHERE author_id = ${authorId} AND status = 'live' AND hidden
              AND hidden_reason = 'restriction'`
        ).count,
      /**
       * Deletes the author's posts, except those under a legal hold (kept as the law requires).
       * @param {string} authorId
       */
      eraseByAuthor: async (authorId) =>
        (await tx`DELETE FROM gossip.posts WHERE author_id = ${authorId} AND NOT legal_hold`).count,
      /** The author's own data, for the export and lawful requests. @param {string} authorId */
      exportByAuthor: async (authorId) =>
        rowsOf(
          await tx`SELECT id, nickname, body, status, category, created_at, live_at, expires_at,
              legal_hold FROM gossip.posts WHERE author_id = ${authorId} ORDER BY created_at`,
        ),
      counts: async () => {
        const rows = await tx`SELECT status, count(*)::int AS n FROM gossip.posts GROUP BY status`;
        return /** @type {{ status: string, n: number }[]} */ (/** @type {any} */ (rows));
      },
      /** Open review queue sizes and the age of the oldest waiting post. @param {Date} now */
      queueStats: async (now) => {
        const [row] = await tx`SELECT
            count(*) FILTER (WHERE status = 'held')::int AS held,
            count(*) FILTER (WHERE urgent AND status IN ('blocked', 'held') AND reviewed_at IS NULL)::int AS urgent,
            count(*) FILTER (WHERE status = 'live' AND hidden)::int AS hidden,
            COALESCE(EXTRACT(EPOCH FROM (${now} - min(created_at) FILTER (WHERE status = 'held'))), 0)::float AS oldest
          FROM gossip.posts`;
        return /** @type {{ held: number, urgent: number, hidden: number, oldest: number }} */ (
          /** @type {any} */ (row)
        );
      },
    },

    reactions: {
      /** @param {string} postId @param {string} userId @param {string} reaction @param {Date} at */
      put: async (postId, userId, reaction, at) => {
        await tx`INSERT INTO gossip.reactions (post_id, user_id, reaction, created_at)
          VALUES (${postId}, ${userId}, ${reaction}, ${at})
          ON CONFLICT (post_id, user_id) DO UPDATE SET reaction = EXCLUDED.reaction`;
      },
      /** @param {string} postId @param {string} userId */
      remove: async (postId, userId) => {
        await tx`DELETE FROM gossip.reactions WHERE post_id = ${postId} AND user_id = ${userId}`;
      },
      /** Counts per reaction for many posts. @param {readonly string[]} ids */
      counts: async (ids) =>
        ids.length === 0
          ? []
          : /** @type {{ postId: string, reaction: string, n: number }[]} */ (
              /** @type {any} */ (
                await tx`SELECT post_id, reaction, count(*)::int AS n FROM gossip.reactions
                  WHERE post_id = ANY(${[...ids]}::uuid[]) GROUP BY post_id, reaction`
              )
            ),
      /** The viewer's own reactions. @param {string} userId @param {readonly string[]} ids */
      mine: async (userId, ids) =>
        ids.length === 0
          ? []
          : /** @type {{ postId: string, reaction: string }[]} */ (
              /** @type {any} */ (
                await tx`SELECT post_id, reaction FROM gossip.reactions
                  WHERE user_id = ${userId} AND post_id = ANY(${[...ids]}::uuid[])`
              )
            ),
      /** @param {string} userId */
      eraseByUser: async (userId) => {
        await tx`DELETE FROM gossip.reactions WHERE user_id = ${userId}`;
      },
      /** @param {string} userId */
      countByUser: async (userId) =>
        /** @type {number} */ (
          /** @type {any} */ (
            (await tx`SELECT count(*)::int AS n FROM gossip.reactions WHERE user_id = ${userId}`)[0]
          ).n
        ),
    },

    reports: {
      /** @param {{ id: string, postId: string, reporterId: string, reason: string, weight: number, at: Date }} r */
      insert: async (r) =>
        (
          await tx`INSERT INTO gossip.reports (id, post_id, reporter_id, reason, weight, created_at)
            VALUES (${r.id}, ${r.postId}, ${r.reporterId}, ${r.reason}, ${r.weight}, ${r.at})
            ON CONFLICT (post_id, reporter_id) DO NOTHING`
        ).count === 1,
      /** Reports since the last review of the post. @param {string} postId @param {Date | null} since */
      weightSince: async (postId, since) => {
        const [row] = await tx`SELECT COALESCE(sum(weight), 0)::float AS total, count(*)::int AS n
          FROM gossip.reports WHERE post_id = ${postId}
            AND (${since}::timestamptz IS NULL OR created_at > ${since}::timestamptz)`;
        return /** @type {{ total: number, n: number }} */ (/** @type {any} */ (row));
      },
      /** Which of the posts the person already reported. @param {string} userId @param {readonly string[]} ids */
      reportedAmong: async (userId, ids) =>
        ids.length === 0
          ? []
          : /** @type {string[]} */ (
              /** @type {any[]} */ (
                await tx`SELECT post_id FROM gossip.reports
                  WHERE reporter_id = ${userId} AND post_id = ANY(${[...ids]}::uuid[])`
              ).map((r) => r.postId)
            ),
      /** @param {string} userId */
      eraseByReporter: async (userId) => {
        await tx`DELETE FROM gossip.reports WHERE reporter_id = ${userId}`;
      },
      /** The reports a person filed (lawful export). @param {string} userId */
      byReporter: async (userId) =>
        rowsOf(
          await tx`SELECT post_id, reason, created_at FROM gossip.reports
            WHERE reporter_id = ${userId} ORDER BY created_at`,
        ),
    },

    nicknames: {
      /** The nicknames usable at a college: on globally and not switched off there. @param {string} collegeId */
      forCollege: async (collegeId) =>
        /** @type {string[]} */ (
          /** @type {any[]} */ (
            await tx`SELECT n.text FROM gossip.nicknames n
              LEFT JOIN gossip.college_nicknames c
                ON c.nickname_id = n.id AND c.college_id = ${collegeId}
              WHERE n.enabled AND COALESCE(c.enabled, true) ORDER BY n.text`
          ).map((r) => r.text)
        ),
      /** Every nickname with the colleges that switched it off. */
      all: async () =>
        rowsOf(
          await tx`SELECT n.id, n.text, n.enabled,
              COALESCE(array_agg(c.college_id::text) FILTER (WHERE NOT c.enabled), '{}'::text[]) AS disabled_colleges,
              count(c.college_id) FILTER (WHERE c.collision)::int AS collisions
            FROM gossip.nicknames n
            LEFT JOIN gossip.college_nicknames c ON c.nickname_id = n.id
            GROUP BY n.id ORDER BY n.text`,
        ),
      /** @param {string} id */
      one: async (id) =>
        rowsOf(
          await tx`SELECT n.id, n.text, n.enabled,
              COALESCE(array_agg(c.college_id::text) FILTER (WHERE NOT c.enabled), '{}'::text[]) AS disabled_colleges,
              count(c.college_id) FILTER (WHERE c.collision)::int AS collisions
            FROM gossip.nicknames n
            LEFT JOIN gossip.college_nicknames c ON c.nickname_id = n.id
            WHERE n.id = ${id} GROUP BY n.id`,
        )[0] ?? null,
      /** @param {string} text */
      findByText: async (text) =>
        /** @type {{ id: string } | null} */ (
          /** @type {any} */ (
            (await tx`SELECT id FROM gossip.nicknames WHERE lower(text) = lower(${text})`)[0]
          ) ?? null
        ),
      /** Whether the text is an enabled nickname at the college. @param {string} text @param {string} collegeId */
      allowedAt: async (text, collegeId) =>
        (
          await tx`SELECT 1 FROM gossip.nicknames n
            LEFT JOIN gossip.college_nicknames c
              ON c.nickname_id = n.id AND c.college_id = ${collegeId}
            WHERE lower(n.text) = lower(${text}) AND n.enabled AND COALESCE(c.enabled, true)`
        ).length === 1,
      /** @param {string} id @param {string} text @param {Date} at */
      insert: async (id, text, at) =>
        (
          await tx`INSERT INTO gossip.nicknames (id, text, created_at, updated_at)
            VALUES (${id}, ${text}, ${at}, ${at}) ON CONFLICT DO NOTHING`
        ).count === 1,
      /** @param {string} id @param {{ text?: string, enabled?: boolean }} f @param {Date} at */
      update: async (id, f, at) =>
        (
          await tx`UPDATE gossip.nicknames SET text = COALESCE(${f.text ?? null}, text),
              enabled = COALESCE(${f.enabled ?? null}, enabled), updated_at = ${at}
            WHERE id = ${id}`
        ).count === 1,
      /** @param {string} id */
      remove: async (id) => (await tx`DELETE FROM gossip.nicknames WHERE id = ${id}`).count === 1,
      /** @param {string} id @param {string} collegeId @param {boolean} enabled @param {boolean} collision @param {Date} at */
      setCollege: async (id, collegeId, enabled, collision, at) => {
        await tx`INSERT INTO gossip.college_nicknames (nickname_id, college_id, enabled, collision, updated_at)
          VALUES (${id}, ${collegeId}, ${enabled}, ${collision}, ${at})
          ON CONFLICT (nickname_id, college_id) DO UPDATE SET enabled = EXCLUDED.enabled,
            collision = EXCLUDED.collision, updated_at = EXCLUDED.updated_at`;
      },
      /** Every nickname id and text, for the nightly name check. */
      allTexts: async () =>
        /** @type {{ id: string, text: string }[]} */ (
          /** @type {any} */ (await tx`SELECT id, text FROM gossip.nicknames WHERE enabled`)
        ),
    },

    blocklist: {
      version: async () =>
        /** @type {number} */ (
          /** @type {any} */ (
            (await tx`SELECT version FROM gossip.blocklist_state WHERE id = 1`)[0]
          ).version
        ),
      activeTerms: async () =>
        rowsOf(
          await tx`SELECT id, term, severity, category, whole_word FROM gossip.blocklist_terms
            WHERE active`,
        ),
      /** Takes the lock that serialises version changes and seeding. */
      lock: async () => {
        await tx`SELECT pg_advisory_xact_lock(hashtextextended('gossip:blocklist', 0))`;
      },
      /** Raises the version by one and returns it. @param {Date} at */
      bump: async (at) =>
        /** @type {number} */ (
          /** @type {any} */ (
            (
              await tx`UPDATE gossip.blocklist_state SET version = version + 1, updated_at = ${at}
                WHERE id = 1 RETURNING version`
            )[0]
          ).version
        ),
      /** @param {{ id: string, term: string, norm: string, severity: string, category: string, lang: string, wholeWord: boolean, version: number, by: string | null, at: Date }} t */
      insert: async (t) =>
        (
          await tx`INSERT INTO gossip.blocklist_terms (id, term, norm, severity, category, lang,
              whole_word, added_version, created_at, created_by)
            VALUES (${t.id}, ${t.term}, ${t.norm}, ${t.severity}, ${t.category}, ${t.lang},
              ${t.wholeWord}, ${t.version}, ${t.at}, ${t.by})
            ON CONFLICT DO NOTHING`
        ).count === 1,
      /** @param {string} id @param {number} version */
      deactivate: async (id, version) =>
        (
          await tx`UPDATE gossip.blocklist_terms SET active = false, removed_version = ${version}
            WHERE id = ${id} AND active`
        ).count === 1,
      /** @param {{ category: string | null, afterId: string | null, limit: number }} q */
      list: async (q) =>
        rowsOf(
          await tx`SELECT id, term, severity, category, lang, whole_word, added_version, created_at
            FROM gossip.blocklist_terms
            WHERE active AND (${q.category}::text IS NULL OR category = ${q.category})
              AND (${q.afterId}::uuid IS NULL OR id > ${q.afterId}::uuid)
            ORDER BY id LIMIT ${q.limit}`,
        ),
      /** @param {string} id */
      one: async (id) =>
        rowsOf(
          await tx`SELECT id, term, severity, category, lang, whole_word, active, added_version,
              created_at
            FROM gossip.blocklist_terms WHERE id = ${id}`,
        )[0] ?? null,
      total: async () =>
        /** @type {number} */ (
          /** @type {any} */ (
            (await tx`SELECT count(*)::int AS n FROM gossip.blocklist_terms WHERE active`)[0]
          ).n
        ),
    },

    settings: {
      /** @param {string} userId */
      find: async (userId) =>
        /** @type {{ hideFromFeed: boolean } | null} */ (
          /** @type {any} */ (
            (await tx`SELECT hide_from_feed FROM gossip.settings WHERE user_id = ${userId}`)[0]
          ) ?? null
        ),
      /** @param {string} userId @param {boolean} hide @param {Date} at */
      setHide: async (userId, hide, at) => {
        await tx`INSERT INTO gossip.settings (user_id, hide_from_feed, updated_at)
          VALUES (${userId}, ${hide}, ${at})
          ON CONFLICT (user_id) DO UPDATE SET hide_from_feed = EXCLUDED.hide_from_feed,
            updated_at = EXCLUDED.updated_at`;
      },
      /** @param {string} userId */
      erase: async (userId) => {
        await tx`DELETE FROM gossip.settings WHERE user_id = ${userId}`;
      },
    },

    colleges: {
      /** The roll-number pattern of a college, if an admin set one. @param {string} collegeId */
      rollRegex: async (collegeId) =>
        /** @type {string | null} */ (
          /** @type {any} */ (
            (
              await tx`SELECT roll_regex FROM gossip.college_rules WHERE college_id = ${collegeId}`
            )[0]
          )?.rollRegex ?? null
        ),
      /** Names of active students at a college, from the published view (never stored here). @param {string} collegeId */
      names: async (collegeId) =>
        /** @type {string[]} */ (
          /** @type {any[]} */ (
            await tx`SELECT name FROM profiles.gossip_names_v WHERE college_id = ${collegeId}`
          ).map((r) => r.name)
        ),
      /**
       * Phase 24 (owner decision D6): whether the person's dating profile is active. A pending,
       * hidden or under-review profile may read Gossip but not post or react.
       * @param {string} userId
       */
      profileActive: async (userId) =>
        (await tx`SELECT 1 FROM profiles.gossip_names_v WHERE user_id = ${userId}`).length > 0,
      /** Active colleges for the admin forms (names of colleges, never of people). */
      list: async () =>
        rowsOf(await tx`SELECT id, name FROM platform.colleges_v ORDER BY name, id`),
      ids: async () =>
        /** @type {string[]} */ (
          /** @type {any[]} */ (
            await tx`SELECT DISTINCT college_id FROM profiles.gossip_names_v`
          ).map((r) => r.collegeId)
        ),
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

/** @typedef {ReturnType<typeof createGossipStores>} GossipStores */
