// @ts-check
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import postgres from 'postgres';
import { systemClock as clock } from '../src/platform/clock.js';
import { createIdGenerator } from '../src/platform/ids.js';

/**
 * Moves a college to another campus cluster (Phase 24, owner decision D15). The cluster is
 * found by name and created on first use, like `college-add.js`. Only the college row changes
 * here: the `profiles.collegeClusters` job (every 10 minutes) moves its students' home cluster,
 * bumps their discovery settings version and rebuilds their decks. Students who were visiting
 * the new cluster are returned home. Matches and chats are untouched.
 *
 *   node scripts/college-move.js --college <college id> --cluster "Greater Noida" --city Noida
 *
 * Runs as the database login (the migration owner), in one transaction.
 * @param {{ sql: import('postgres').Sql, newId: () => string, collegeId: string, cluster: string, city?: string }} input
 * @returns {Promise<{ clusterId: string, previous: string, created: boolean }>}
 */
export async function moveCollege({ sql, newId, collegeId, cluster, city }) {
  return sql.begin(async (tx) => {
    const [college] = await tx`SELECT id, cluster_id, city FROM platform.colleges
      WHERE id = ${collegeId} FOR UPDATE`;
    if (!college) throw new Error(`no college ${collegeId}`);
    const [existing] = await tx`SELECT id FROM platform.campus_clusters WHERE name = ${cluster}`;
    const clusterId = existing?.id ?? newId();
    if (!existing) {
      await tx`INSERT INTO platform.campus_clusters (id, name, city)
        VALUES (${clusterId}, ${cluster}, ${city ?? college.city})`;
    }
    if (clusterId !== college.cluster_id) {
      await tx`UPDATE platform.colleges SET cluster_id = ${clusterId} WHERE id = ${collegeId}`;
    }
    return { clusterId, previous: college.cluster_id, created: !existing };
  });
}

async function main() {
  const { values } = parseArgs({
    options: {
      college: { type: 'string' },
      cluster: { type: 'string' },
      city: { type: 'string' },
    },
  });
  if (!values.college || !values.cluster) {
    throw new Error(
      'usage: node scripts/college-move.js --college <college id> --cluster <campus cluster> ' +
        '[--city <city, for a new cluster>]',
    );
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const result = await moveCollege({
      sql,
      newId: createIdGenerator({ clock }),
      collegeId: values.college,
      cluster: values.cluster,
      city: values.city,
    });
    process.stdout.write(
      result.clusterId === result.previous
        ? `college already in cluster ${result.clusterId}\n`
        : `college moved to cluster ${result.clusterId}${result.created ? ' (new)' : ''}; ` +
            `students follow within 10 minutes (profiles.collegeClusters)\n`,
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(
      `college-move failed: ${error instanceof Error ? error.message : error}\n`,
    );
    process.exitCode = 1;
  });
}
