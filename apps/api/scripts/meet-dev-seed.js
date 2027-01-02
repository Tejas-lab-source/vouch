// @ts-check
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { z } from 'zod';
import { seedGuard } from './clubs-dev-seed.js';

/**
 * Phase 34 (Meet here) — LOCAL ONLY. Adds a made-up "Demo campus (fake)" to a college and four
 * made-up meeting places on it, matching the fake map `apps/web/public/campus-maps/demo.svg`
 * (listed in `chat/domain/meet-maps.js`). None of this is a real place: it exists so the picker
 * can be tried and screenshotted. It never touches a real campus and refuses any database that is
 * not local (the same guard as the clubs dev seed).
 *
 *   node scripts/meet-dev-seed.js add <collegeId>   # adds the demo campus and its places
 *   node scripts/meet-dev-seed.js remove            # removes them
 */
export const DEMO_CAMPUS_ID = '01936f3e-0000-7000-8000-00000000c0de';

export const DEMO_PLACES = Object.freeze([
  {
    n: 1,
    name: 'Demo Canteen',
    note: 'Made-up place',
    spot: 'By the blue door',
    icon: 'food',
    x: 28,
    y: 36,
  },
  {
    n: 2,
    name: 'Demo Library',
    note: 'Made-up place',
    spot: 'Front steps',
    icon: 'library',
    x: 66,
    y: 30,
  },
  {
    n: 3,
    name: 'Demo Main Gate',
    note: 'Made-up place',
    spot: 'Under the arch',
    icon: 'gate',
    x: 50,
    y: 84,
  },
  {
    n: 4,
    name: 'Demo Lawn',
    note: 'Made-up place',
    spot: 'Near the fountain',
    icon: 'garden',
    x: 46,
    y: 56,
  },
]);

/** @param {number} n */
const placeId = (n) => `01936f3e-0000-7000-8000-00000000c0${(0xd0 + n).toString(16)}`;

/** @param {import('postgres').Sql} sql @param {string} collegeId */
export async function addMeetSeed(sql, collegeId) {
  await sql.begin(async (tx) => {
    await tx`INSERT INTO platform.campuses (id, college_id, name, slug)
      VALUES (${DEMO_CAMPUS_ID}, ${collegeId}, 'Demo campus (fake)', 'demo-campus-fake')
      ON CONFLICT (id) DO NOTHING`;
    for (const [i, p] of DEMO_PLACES.entries()) {
      await tx`INSERT INTO chat.meet_places
        (id, campus_id, name, note, spot, icon, pin_x, pin_y, position, active, created_at, updated_at)
        VALUES (${placeId(p.n)}, ${DEMO_CAMPUS_ID}, ${p.name}, ${p.note}, ${p.spot}, ${p.icon},
                ${p.x}, ${p.y}, ${i}, true, now(), now())
        ON CONFLICT (id) DO NOTHING`;
    }
  });
}

/** @param {import('postgres').Sql} sql */
export async function removeMeetSeed(sql) {
  await sql.begin(async (tx) => {
    await tx`DELETE FROM chat.meet_plans WHERE place_id = ANY (${DEMO_PLACES.map((p) => placeId(p.n))}::uuid[])`;
    await tx`DELETE FROM chat.meet_places WHERE campus_id = ${DEMO_CAMPUS_ID}`;
    await tx`UPDATE identity.users SET campus_id = NULL WHERE campus_id = ${DEMO_CAMPUS_ID}`;
    await tx`DELETE FROM platform.campuses WHERE id = ${DEMO_CAMPUS_ID}`;
  });
}

async function main() {
  const [command = 'add', collegeId] = process.argv.slice(2);
  if (command !== 'add' && command !== 'remove') {
    throw new Error('usage: node scripts/meet-dev-seed.js add <collegeId> | remove');
  }
  const { DATABASE_URL } = z
    .object({ DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }) })
    .parse(process.env);
  const url = new URL(DATABASE_URL);
  const refusal = seedGuard(process.env, {
    host: url.hostname,
    port: url.port || 5432,
    database: url.pathname.slice(1),
  });
  if (refusal) throw new Error(refusal);
  const sql = postgres(DATABASE_URL, { max: 1, connect_timeout: 15, onnotice: () => {} });
  try {
    if (command === 'remove') await removeMeetSeed(sql);
    else await addMeetSeed(sql, z.uuid().parse(collegeId));
    process.stdout.write(`meet seed: ${command} done\n`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write(`meet seed failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  });
}
