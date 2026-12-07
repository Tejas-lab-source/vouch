// @ts-check
import { createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { z } from 'zod';
import { createPrng } from './lib/prng.js';
import { profileV2 } from './lib/profile-v2-seed.js';
import { uuidv7From } from '../src/platform/ids.js';

/** Fixed inputs: the same seed always produces byte-identical rows. */
const SEED = 20261121;
/** Load tests only (Phase 17): `SEED_USERS` and `SEED_CLUSTERS` scale the seed; the defaults are the fixed 2,000 in one cluster. */
const USER_COUNT = Number(process.env.SEED_USERS ?? 2000);
const CLUSTER_COUNT = Number(process.env.SEED_CLUSTERS ?? 1);
const BATCH_SIZE = 500;
const BASE_TIME_MS = Date.UTC(2026, 8, 1); // 2026-09-01, synthetic sign-up start
const SIGNUP_SPACING_MS = 60_000;
const DAY_MS = 86_400_000;

/** Not a secret: synthetic users need a stable HMAC key so their email_hmac is repeatable. */
const SEED_HMAC_KEY = 'vouch-synthetic-seed-key';

const CLUSTER = { name: 'Demo Cluster', city: 'Pune' };
const COLLEGES = [
  { name: 'Northfield Institute of Technology', domain: 'northfield.example.edu' },
  { name: 'Riverside College of Arts and Science', domain: 'riverside.example.edu' },
];
const FIRST_NAMES = [
  'Aarav',
  'Aditi',
  'Arjun',
  'Diya',
  'Ishaan',
  'Kavya',
  'Meera',
  'Neel',
  'Priya',
  'Rohan',
  'Saanvi',
  'Tara',
  'Vihaan',
  'Zara',
  'Kabir',
  'Anaya',
  'Dev',
  'Isha',
  'Reyansh',
  'Myra',
];
/** Gender codes are placeholders until packages/contracts defines them (Phase 3). */
const GENDERS = [0, 1, 2];

/**
 * @typedef {object} SeedCounts
 * @property {number} clusters
 * @property {number} colleges
 * @property {number} users
 * @property {number} profiles
 * @property {number} photos
 */

/**
 * Returns a deterministic id for the n-th entity of a kind.
 * @param {import('./lib/prng.js').Prng} prng
 * @param {number} timestampMs
 */
function nextId(prng, timestampMs) {
  return uuidv7From(timestampMs, prng.bytes(10));
}

/**
 * Builds every row in memory from the fixed seed.
 * @returns {{ cluster: object, clusters: object[], colleges: object[], users: object[], profiles: object[], photos: object[], sections: object[] }}
 */
export function buildSeedData() {
  const prng = createPrng(SEED);
  const cluster = { id: nextId(prng, BASE_TIME_MS), ...CLUSTER };
  const colleges = COLLEGES.map((college) => ({
    id: nextId(prng, BASE_TIME_MS),
    name: college.name,
    email_domains: [college.domain],
    cluster_id: cluster.id,
    city: CLUSTER.city,
  }));
  // More clusters (load tests): their own random stream, so the first cluster never moves.
  const extra = createPrng(SEED + 7_000_000);
  const clusters = [cluster];
  const collegesOf = [colleges];
  for (let c = 1; c < CLUSTER_COUNT; c += 1) {
    const extraCluster = {
      id: nextId(extra, BASE_TIME_MS),
      name: `Load Cluster ${c}`,
      city: CLUSTER.city,
    };
    clusters.push(extraCluster);
    const own = COLLEGES.map((college) => ({
      id: nextId(extra, BASE_TIME_MS),
      name: `${college.name} ${c}`,
      email_domains: [`c${c}.${college.domain}`],
      cluster_id: extraCluster.id,
      city: CLUSTER.city,
    }));
    collegesOf.push(own);
    colleges.push(...own);
  }

  /** @type {object[]} */
  const users = [];
  /** @type {object[]} */
  const profiles = [];
  /** @type {object[]} */
  const photos = [];
  /** @type {object[]} */
  const sections = [];

  for (let i = 0; i < USER_COUNT; i += 1) {
    const createdMs = BASE_TIME_MS + i * SIGNUP_SPACING_MS;
    const picked = prng.pick(colleges.slice(0, COLLEGES.length));
    const home = clusters[i % clusters.length];
    const college =
      CLUSTER_COUNT === 1
        ? picked
        : (collegesOf[i % clusters.length] ?? colleges)[i % COLLEGES.length];
    const domain = college.email_domains[0];
    const id = nextId(prng, createdMs);
    const ageDays = prng.int(18 * 366, 25 * 365);
    const birthDate = new Date(createdMs - ageDays * DAY_MS).toISOString().slice(0, 10);
    const gender = prng.pick(GENDERS);

    users.push({
      id,
      public_id: Buffer.from(prng.bytes(16)).toString('base64url'),
      college_id: college.id,
      email_hmac: createHmac('sha256', SEED_HMAC_KEY).update(`user${i}@${domain}`).digest(),
      status: 'active',
      birth_date: birthDate,
      grad_year: prng.int(2027, 2030),
      created_at: new Date(createdMs),
      updated_at: new Date(createdMs),
    });

    // Phase 16 (ADR 0049): Profile v2 data from its own random stream, so nothing above moves.
    const v2 = profileV2(createPrng(SEED + 1 + i), { gender });
    sections.push({
      user_id: id,
      type: 'prompts',
      schema_version: 1,
      data: v2.prompts,
      position: 0,
      updated_at: new Date(createdMs),
    });
    profiles.push({
      ...v2.columns,
      onboarding_completed_at: new Date(createdMs),
      visibility_mode: 'public',
      user_id: id,
      college_id: college.id,
      cluster_id: home.id,
      name: prng.pick(FIRST_NAMES),
      gender,
      interested_in: gender === 2 ? [0, 1, 2] : [prng.pick([0, 1])],
      birth_date: birthDate,
      min_age: 18,
      max_age: prng.int(24, 30),
      status: 'active',
      last_active_at: new Date(createdMs + prng.int(0, 30) * DAY_MS),
      created_at: new Date(createdMs),
      updated_at: new Date(createdMs),
    });

    const photoCount = prng.int(2, 4);
    for (let position = 0; position < photoCount; position += 1) {
      const photoId = nextId(prng, createdMs);
      // Same layout as the media worker (ADR 0012): a random key per photo, never the user id.
      const photoKey = Buffer.from(prng.bytes(16)).toString('base64url');
      photos.push({
        id: photoId,
        user_id: id,
        upload_id: photoId,
        status: 'approved',
        position,
        key_1080: `photos/${photoKey}/${photoId}_1080.webp`,
        key_400: `photos/${photoKey}/${photoId}_400.webp`,
        created_at: new Date(createdMs),
        updated_at: new Date(createdMs),
      });
    }
  }

  return { cluster, clusters, colleges, users, profiles, photos, sections };
}

/**
 * Inserts rows in batches, skipping rows that already exist.
 * @param {import('postgres').Sql | import('postgres').TransactionSql} tx
 * @param {string} table  Fully qualified, from the fixed list in `seed` only.
 * @param {object[]} rows
 * @param {string} conflictTarget
 */
async function insertAll(tx, table, rows, conflictTarget) {
  const [schema, name] = table.split('.');
  for (let start = 0; start < rows.length; start += BATCH_SIZE) {
    const batch = rows.slice(start, start + BATCH_SIZE);
    await tx`INSERT INTO ${tx(schema)}.${tx(name)} ${tx(batch)} ON CONFLICT (${tx(conflictTarget)}) DO NOTHING`;
  }
}

/**
 * Seeds synthetic data idempotently in one transaction. Safe to run repeatedly.
 * @param {import('postgres').Sql} sql  Connection with write access to the seeded schemas.
 * @returns {Promise<SeedCounts>} Row counts after seeding.
 */
export async function seed(sql) {
  const data = buildSeedData();
  await sql.begin(async (tx) => {
    await insertAll(tx, 'platform.campus_clusters', data.clusters, 'id');
    await insertAll(tx, 'platform.colleges', data.colleges, 'id');
    await insertAll(tx, 'identity.users', data.users, 'id');
    await insertAll(tx, 'profiles.profiles', data.profiles, 'user_id');
    await insertAll(tx, 'profiles.photos', data.photos, 'id');
    for (let start = 0; start < data.sections.length; start += BATCH_SIZE) {
      const batch = data.sections.slice(start, start + BATCH_SIZE).map((row) => ({
        ...row,
        data: tx.json(/** @type {any} */ (/** @type {any} */ (row).data)),
      }));
      await tx`INSERT INTO profiles.profile_sections ${tx(/** @type {any} */ (batch))} ON CONFLICT (user_id, type) DO NOTHING`;
    }
  });

  const [counts] = await sql`
    SELECT
      (SELECT count(*)::int FROM platform.campus_clusters) AS clusters,
      (SELECT count(*)::int FROM platform.colleges) AS colleges,
      (SELECT count(*)::int FROM identity.users) AS users,
      (SELECT count(*)::int FROM profiles.profiles) AS profiles,
      (SELECT count(*)::int FROM profiles.photos) AS photos`;
  return /** @type {SeedCounts} */ (/** @type {unknown} */ (counts));
}

const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  NODE_ENV: z.string().optional(),
});

/**
 * CLI: `node scripts/seed.js`, reading DATABASE_URL. Refuses to run in production.
 * @returns {Promise<void>}
 */
async function main() {
  const env = envSchema.parse(process.env);
  if (env.NODE_ENV === 'production') throw new Error('refusing to seed with NODE_ENV=production');
  const sql = postgres(env.DATABASE_URL, { max: 1, connect_timeout: 10, onnotice: () => {} });
  try {
    const started = performance.now();
    const counts = await seed(sql);
    const ms = Math.round(performance.now() - started);
    process.stdout.write(`seeded in ${ms} ms: ${JSON.stringify(counts)}\n`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write(`seed failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  });
}
