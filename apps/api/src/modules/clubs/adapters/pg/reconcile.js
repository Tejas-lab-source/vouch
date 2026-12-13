// @ts-check

/**
 * Phase 26: the safety net for the follower and post counters, which triggers keep in the same
 * transaction. Recomputes both for every club and fixes only the rows that drifted. Returns how
 * many clubs were fixed (0 when the triggers did their job).
 * @param {import('postgres').Sql | import('postgres').TransactionSql} sql
 * @returns {Promise<{ fixed: number }>}
 */
export async function reconcileClubCounters(sql) {
  const result = await sql`
    WITH actual AS (
      SELECT c.id,
        (SELECT count(*)::int FROM clubs.follows f WHERE f.club_id = c.id) AS followers,
        (SELECT count(*)::int FROM clubs.posts p WHERE p.club_id = c.id AND p.status = 'published'
          AND p.disabled_at IS NULL AND p.hidden_at IS NULL AND p.deleted_at IS NULL) AS posts
      FROM clubs.clubs c
    )
    UPDATE clubs.clubs c SET follower_count = actual.followers, post_count = actual.posts
    FROM actual
    WHERE actual.id = c.id
      AND (c.follower_count <> actual.followers OR c.post_count <> actual.posts)`;
  return { fixed: result.count };
}
