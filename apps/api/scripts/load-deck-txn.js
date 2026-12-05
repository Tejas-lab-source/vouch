// @ts-check
/**
 * Load test only: Postgres transactions per `GET /v1/deck` call. Calls the deck of `N` students
 * one after another on a quiet system (no worker running) and divides the change in
 * `pg_stat_database` commits and rollbacks by N.
 * Usage: DATABASE_URL=… BASE_URL=http://127.0.0.1:53000 node scripts/load-deck-txn.js [N=100]
 */
import { readFile } from 'node:fs/promises';
import postgres from 'postgres';

const env = process.env;
if (!env.DATABASE_URL || !env.BASE_URL) throw new Error('DATABASE_URL and BASE_URL are required');
const n = Number(process.argv[2] ?? 100);
const users = JSON.parse(
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the load tool's own file
  await readFile(new URL('../../../load/out/users.json', import.meta.url), 'utf8'),
).slice(1500, 1500 + n);
const sql = postgres(env.DATABASE_URL, { max: 1 });
const count = async () =>
  Number(
    (
      await sql`SELECT xact_commit + xact_rollback AS n FROM pg_stat_database
        WHERE datname = current_database()`
    )[0].n,
  );
// Postgres flushes its transaction counters lazily (up to 10 s for an idle backend).
const settle = () => new Promise((r) => setTimeout(r, 12_000));
// Two rounds: the first call of each student also loads their session and block-list caches; the
// second is a steady-state call.
for (const round of ['first call', 'second call']) {
  await settle();
  const before = await count();
  let ok = 0;
  for (const u of users) {
    const res = await fetch(`${env.BASE_URL}/v1/deck`, {
      headers: { authorization: `Bearer ${u.token}`, 'x-app-version': '1.0.0' },
    });
    if (res.status === 200) ok += 1;
  }
  await settle();
  // The two `count` reads are two transactions of this script.
  const per = ((await count()) - before - 1) / n;
  process.stdout.write(
    `${round}: ${ok} of ${n} deck calls; Postgres transactions per call: ${per.toFixed(2)}\n`,
  );
}
await sql.end();
