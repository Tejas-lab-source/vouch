// @ts-check
/**
 * Prepares the Phase 18 Radar load test (`load/run-radar.sh`). Development and load environments
 * only. Run after `load-prepare.js` (which writes `load/out/users.json`).
 *
 * For the first `--active` students it gives the Radar consent and the "all students" choice
 * (rows written directly), and writes `load/out/radar-users.json`: `[{ id, publicId, token, lat,
 * lng }]`. The synthetic positions are spread over each campus cluster: 40% in a 300 m hot spot
 * (a canteen or a lecture block: the dense case, the crowd rule satisfied), the rest over about
 * 1.5 km. These are made-up coordinates; nothing here is a real place.
 * Usage: DATABASE_URL=… node scripts/load-radar-prepare.js [--active 2000]
 */
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { RADAR_CONSENT_VERSION } from '@vouch/contracts';
import postgres from 'postgres';
import { createPrng } from './lib/prng.js';

const OUT = fileURLToPath(new URL('../../../load/out/', import.meta.url));
const { values } = parseArgs({ options: { active: { type: 'string', default: '2000' } } });
const env = process.env;
if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
if (env.DEPLOY_ENV === 'production' || env.DEPLOY_ENV === 'staging') {
  throw new Error('never run the load preparation against a deployed environment');
}
const sql = postgres(env.DATABASE_URL, { max: 2, onnotice: () => {} });
const prng = createPrng(20261213);
const DEG_PER_M = 1 / 111_320;

try {
  const tokens = new Map(
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed path under load/out
    JSON.parse(await readFile(`${OUT}users.json`, 'utf8')).map((/** @type {any} */ u) => [u.id, u]),
  );
  const rows = await sql`SELECT user_id, cluster_id FROM profiles.candidates_v ORDER BY user_id`;
  const clusters = [...new Set(rows.map((r) => r.cluster_id))].sort();
  // The same number of students from every cluster, so each campus is equally busy.
  const perCluster = Math.ceil(Number(values.active) / Math.max(clusters.length, 1));
  /** @type {Map<string, number>} */
  const taken = new Map();
  const chosen = rows.filter((r) => {
    const n = taken.get(r.cluster_id) ?? 0;
    if (n >= perCluster || !tokens.has(r.user_id)) return false;
    taken.set(r.cluster_id, n + 1);
    return true;
  });
  const users = chosen.map((r) => {
    const c = clusters.indexOf(r.cluster_id);
    const [lat0, lng0] = [12 + c * 0.2, 77 + c * 0.01];
    const hot = prng.next() < 0.4;
    const radius = hot ? 150 : 750;
    const [dx, dy] = [(prng.next() * 2 - 1) * radius, (prng.next() * 2 - 1) * radius];
    const user = tokens.get(r.user_id);
    return {
      id: r.user_id,
      publicId: user.publicId,
      token: user.token,
      lat: lat0 + dy * DEG_PER_M,
      lng: lng0 + dx * DEG_PER_M,
    };
  });
  for (let start = 0; start < users.length; start += 1000) {
    const batch = users.slice(start, start + 1000);
    await sql`INSERT INTO identity.consents ${sql(
      batch.map((u) => ({
        id: randomUUID(),
        user_id: u.id,
        notice_version: env.PRIVACY_NOTICE_VERSION ?? '2026-12-draft-4',
        text_version: RADAR_CONSENT_VERSION,
        purposes: ['radar'],
      })),
    )}`;
    await sql`INSERT INTO radar.settings ${sql(
      batch.map((u) => ({ user_id: u.id, visibility: 'all_students' })),
    )} ON CONFLICT (user_id) DO UPDATE SET visibility = 'all_students'`;
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed path under load/out
  await writeFile(`${OUT}radar-users.json`, JSON.stringify(users));
  process.stdout.write(`prepared ${users.length} Radar students in ${taken.size} clusters\n`);
} finally {
  await sql.end({ timeout: 5 });
}
