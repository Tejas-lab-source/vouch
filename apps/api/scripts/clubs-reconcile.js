// @ts-check
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { reconcileClubCounters } from '../src/modules/clubs/adapters/pg/reconcile.js';

/**
 * Phase 26: recomputes every club's follower and post counters now (the daily `clubs.tick`
 * does the same). Safe to re-run; only drifted rows change. Runs as the database login:
 *
 *   node scripts/clubs-reconcile.js
 */
async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const { fixed } = await reconcileClubCounters(sql);
    process.stdout.write(`clubs-reconcile: ${fixed} club(s) fixed\n`);
  } finally {
    await sql.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
