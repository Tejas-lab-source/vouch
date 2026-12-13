// @ts-check
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

/**
 * Phase 26 (stage A): sets `identity.users.campus_id` for students whose college has exactly
 * one campus. Students of multi-campus colleges (JIIT) are left unset: the app asks them once.
 * Idempotent (only rows with no campus are touched) and safe to re-run. Runs as the database
 * login (the migration owner):
 *
 *   node scripts/campus-backfill.js
 *
 * @param {{ sql: import('postgres').Sql, batch?: number }} input
 * @returns {Promise<{ updated: number }>}
 */
export async function backfillCampuses({ sql, batch = 5000 }) {
  let updated = 0;
  for (;;) {
    const result = await sql`
      WITH one AS (
        SELECT college_id, min(id::text)::uuid AS campus_id
        FROM platform.campuses GROUP BY college_id HAVING count(*) = 1
      ), todo AS (
        SELECT u.id, one.campus_id FROM identity.users u
        JOIN one ON one.college_id = u.college_id
        WHERE u.campus_id IS NULL
        LIMIT ${batch}
      )
      UPDATE identity.users u SET campus_id = todo.campus_id
      FROM todo WHERE u.id = todo.id`;
    updated += result.count;
    if (result.count < batch) return { updated };
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const { updated } = await backfillCampuses({ sql });
    process.stdout.write(`campus set for ${updated} student(s)\n`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(
      `campus-backfill failed: ${error instanceof Error ? error.message : error}\n`,
    );
    process.exitCode = 1;
  });
}
