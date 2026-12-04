// @ts-check
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import postgres from 'postgres';
import { systemClock as clock } from '../src/platform/clock.js';
import { createIdGenerator } from '../src/platform/ids.js';
import { addCollege } from './college-add.js';

/**
 * Adds many colleges at once from a JSON file (default `scripts/data/india-colleges.json`),
 * each through `addCollege` (the same rules as `college-add.js`: its own transaction, exact email
 * domains, and a domain can belong to one active college only).
 *
 * Safe to run again: a college whose domain already belongs to an active college is reported as
 * "already there" and left alone. `--dry-run` checks everything and changes nothing.
 *
 *   node scripts/colleges-import.js --dry-run
 *   node scripts/colleges-import.js
 *   node scripts/colleges-import.js --invite-only      (sign-up needs an invite code)
 *
 * @param {{
 *   sql: import('postgres').Sql,
 *   newId: () => string,
 *   colleges: { name: string, city: string, cluster?: string, domains: string[] }[],
 *   inviteOnly?: boolean,
 *   dryRun?: boolean,
 * }} input
 * @returns {Promise<{ added: string[], existing: string[], failed: { name: string, error: string }[] }>}
 */
export async function importColleges({ sql, newId, colleges, inviteOnly = false, dryRun = false }) {
  /** @type {string[]} */
  const added = [];
  /** @type {string[]} */
  const existing = [];
  /** @type {{ name: string, error: string }[]} */
  const failed = [];
  for (const college of colleges) {
    const domains = college.domains.map((d) => d.trim().toLowerCase());
    try {
      const taken = await sql`SELECT name FROM platform.colleges
        WHERE active AND email_domains && ${domains}::text[]`;
      if (taken.length > 0) {
        existing.push(college.name);
        continue;
      }
      if (!dryRun) {
        await addCollege({
          sql,
          newId,
          name: college.name,
          city: college.city,
          cluster: college.cluster ?? college.city,
          domains,
          inviteOnly,
        });
      }
      added.push(college.name);
    } catch (error) {
      failed.push({
        name: college.name,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { added, existing, failed };
}

async function main() {
  const { values } = parseArgs({
    options: {
      file: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      'invite-only': { type: 'boolean', default: false },
    },
  });
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const file = values.file ?? fileURLToPath(new URL('./data/india-colleges.json', import.meta.url));
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the operator's own list (--file) or the bundled one
  const data = JSON.parse(await readFile(file, 'utf8'));
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const dryRun = values['dry-run'] === true;
    const result = await importColleges({
      sql,
      newId: createIdGenerator({ clock }),
      colleges: data.colleges,
      inviteOnly: values['invite-only'] === true,
      dryRun,
    });
    process.stdout.write(
      `${dryRun ? 'Dry run (nothing changed). ' : ''}` +
        `${dryRun ? 'Would add' : 'Added'}: ${result.added.length}. ` +
        `Already there: ${result.existing.length}. Failed: ${result.failed.length}.\n`,
    );
    for (const f of result.failed) process.stdout.write(`  FAILED ${f.name}: ${f.error}\n`);
    if (result.failed.length > 0) process.exitCode = 1;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(
      `colleges-import failed: ${error instanceof Error ? error.message : error}\n`,
    );
    process.exitCode = 1;
  });
}
