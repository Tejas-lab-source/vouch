// @ts-check
import { createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { z } from 'zod';
import { createPrng } from './lib/prng.js';
import { profileV2 } from './lib/profile-v2-seed.js';
import { removeRowsByIds } from './lib/remove-by-ids.js';
import { uuidv7From } from '../src/platform/ids.js';

/**
 * Phase 26 dev seed for College Hub and Clubs (`pnpm --filter @vouch/api clubs:seed` /
 * `clubs:unseed`). Local and test databases only: it refuses NODE_ENV=production, the URL in
 * PRODUCTION_DATABASE_URL and any database host that is not local or private (`seedGuard`).
 *
 * Adds, at JIIT Noida, Sector 62: twelve fake students, eight clubs (seven active with an admin,
 * one unclaimed), posts and followers (some with the bell on). The college and its campuses are
 * used if they already exist and created otherwise. Every id comes from a fixed random stream,
 * so `remove` recomputes them and deletes every row that points at one, without a tracking
 * table. A JIIT college that was already there is left in place.
 */

const SEED = 20261229;
const ID_TIME_MS = Date.UTC(2026, 11, 20);
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** Not a secret: fake students need a stable key so their email_hmac is repeatable and unique. */
const SEED_HMAC_KEY = 'vouch-clubs-dev-seed-key';
export const JIIT_DOMAIN = 'mail.jiit.ac.in';
const LABEL = 'Dev seed, not a real person.';

const NAMES = [
  'Aarav',
  'Ananya',
  'Kabir',
  'Ishita',
  'Rohan',
  'Meher',
  'Vivaan',
  'Sanya',
  'Arnav',
  'Tanvi',
  'Yash',
  'Nidhi',
];

/**
 * The clubs. `admin` is the index of the student who runs it (with `title`); `editor` adds a
 * second member. `unclaimed` clubs have no team, no posts and no followers.
 * @type {{ name: string, category: string, about: string, howToJoin?: string, recruiting?: boolean,
 *   founded?: number, faculty?: string, admin?: number, title?: string, editor?: number,
 *   unclaimed?: boolean, posts: string[], followers: number[], bells?: number[] }[]}
 */
export const SEED_CLUBS = [
  {
    name: 'Coding Ninjas JIIT (dev)',
    category: 'tech',
    about: 'Weekly DSA practice, hackathon teams and open-source sprints. Dev seed club.',
    howToJoin: 'Come to any Saturday session in LT-2. No test, just show up.',
    recruiting: true,
    founded: 2016,
    faculty: 'Dr. A. Sharma',
    admin: 0,
    title: 'President',
    editor: 1,
    posts: [
      'DSA practice starts this Saturday at 10 in LT-2. Beginners very welcome.',
      'Our team made the hackathon finals. Thank you to everyone who stayed up debugging!',
      'Open-source sprint next week: pick a good-first-issue and we will pair you up.',
    ],
    followers: [2, 3, 4, 5, 6, 7],
    bells: [2, 3],
  },
  {
    name: 'Jhankaar Dance Crew (dev)',
    category: 'dance_music',
    about: 'Hip-hop, contemporary and Bollywood. Auditions every semester. Dev seed club.',
    recruiting: true,
    founded: 2012,
    admin: 2,
    title: 'Captain',
    posts: ['Auditions for the fest team are open. Bring one song you love dancing to.'],
    followers: [0, 3, 5, 8, 9],
    bells: [8],
  },
  {
    name: 'Shutterbugs Photography (dev)',
    category: 'cultural',
    about: 'Photo walks, editing sessions and campus exhibitions. Dev seed club.',
    founded: 2018,
    admin: 3,
    title: 'Secretary',
    posts: [
      'Photo walk on Sunday morning. Meet at Gate 1 at 7, phones count as cameras.',
      'Exhibition shortlist is up on the notice board. 200 entries, thank you!',
    ],
    followers: [1, 4, 10],
  },
  {
    name: 'Literary Society (dev)',
    category: 'literary',
    about: 'Open mics, slam poetry and the annual magazine. Dev seed club.',
    faculty: 'Prof. R. Mehta',
    admin: 4,
    title: 'Editor-in-chief',
    posts: ['Submissions for the magazine close on Friday. Poems, stories, art: all welcome.'],
    followers: [0, 6, 11],
  },
  {
    name: 'E-Cell JIIT (dev)',
    category: 'entrepreneurship',
    about: 'Startup talks, pitch nights and founder office hours. Dev seed club.',
    founded: 2014,
    admin: 5,
    title: 'Head',
    editor: 6,
    posts: [
      'Pitch night is back. Five minutes, three judges, one prize. Sign-ups at the stall.',
      'Founder office hours on Wednesday, 4 to 6, in the incubation centre.',
    ],
    followers: [1, 2, 7, 9, 10, 11],
    bells: [7],
  },
  {
    name: 'Sports Committee (dev)',
    category: 'sports',
    about: 'Inter-college fixtures, trials and the sports week. Dev seed club.',
    admin: 7,
    title: 'Sports Secretary',
    posts: ['Cricket trials on the main ground, Thursday 5 pm. Bring your own kit if you can.'],
    followers: [0, 2, 8],
  },
  {
    name: 'NSS Unit (dev)',
    category: 'social_service',
    about: 'Teaching drives, blood donation camps and clean-up weekends. Dev seed club.',
    faculty: 'Dr. S. Gupta',
    admin: 8,
    title: 'Coordinator',
    posts: ['Blood donation camp next Tuesday in the sports complex. Walk-ins welcome.'],
    followers: [3, 4, 9],
  },
  {
    name: 'Quiz Club (dev)',
    category: 'other',
    about: 'Weekly quizzes on everything. Nobody runs this page yet: claim it. Dev seed club.',
    unclaimed: true,
    posts: [],
    followers: [],
  },
];

/** @param {import('./lib/prng.js').Prng} prng */
const nextId = (prng) => uuidv7From(ID_TIME_MS, prng.bytes(10));

/** Every seed id, in a fixed order. Pure. */
export function seedIds() {
  const prng = createPrng(SEED);
  const clusterId = nextId(prng);
  const collegeId = nextId(prng);
  const people = NAMES.map(() => ({
    userId: nextId(prng),
    publicId: Buffer.from(prng.bytes(16)).toString('base64url'),
  }));
  const clubs = SEED_CLUBS.map((club) => ({
    clubId: nextId(prng),
    adminGrantId: nextId(prng),
    editorGrantId: nextId(prng),
    postIds: club.posts.map(() => nextId(prng)),
  }));
  const all = [
    clusterId,
    collegeId,
    ...people.map((p) => p.userId),
    ...clubs.flatMap((c) => [c.clubId, c.adminGrantId, c.editorGrantId, ...c.postIds]),
  ];
  return { clusterId, collegeId, people, clubs, all };
}

/**
 * Builds every club, grant, post and follow row for one college and campus. Pure.
 * @param {{ collegeId: string, campusId: string, clusterId: string }} where
 * @param {Date} now
 */
export function buildSeedRows(where, now) {
  const ids = seedIds();
  const prng = createPrng(SEED + 1);
  const nowMs = now.getTime();
  const createdAt = new Date(ID_TIME_MS);

  /** @type {Record<string, any>[]} */ const users = [];
  /** @type {Record<string, any>[]} */ const profiles = [];
  ids.people.forEach((person, i) => {
    const gender = i % 2;
    const age = prng.int(18, 22);
    const birthDate = new Date(Date.UTC(now.getUTCFullYear() - age - 1, prng.int(0, 11), 10))
      .toISOString()
      .slice(0, 10);
    const v2 = profileV2(createPrng(SEED + 100 + i), { gender });
    users.push({
      id: person.userId,
      public_id: person.publicId,
      college_id: where.collegeId,
      campus_id: where.campusId,
      email_hmac: createHmac('sha256', SEED_HMAC_KEY).update(`club${i}@seed.invalid`).digest(),
      status: 'active',
      birth_date: birthDate,
      grad_year: now.getUTCFullYear() + prng.int(1, 3),
      created_at: createdAt,
      updated_at: createdAt,
    });
    profiles.push({
      ...v2.columns,
      bio: `${LABEL} ${v2.columns.bio}`.slice(0, 500),
      onboarding_completed_at: createdAt,
      visibility_mode: 'public',
      privacy_chosen_at: createdAt,
      user_id: person.userId,
      college_id: where.collegeId,
      cluster_id: where.clusterId,
      name: NAMES.at(i) ?? 'Seed',
      gender,
      interested_in: [1 - gender],
      birth_date: birthDate,
      min_age: 18,
      max_age: 30,
      status: 'active',
      last_active_at: new Date(nowMs - prng.int(5, 600) * 60_000),
      created_at: createdAt,
      updated_at: createdAt,
    });
  });
  /** @param {number} i */
  const person = (i) => /** @type {string} */ (ids.people.at(i)?.userId);

  /** @type {Record<string, any>[]} */ const clubs = [];
  /** @type {Record<string, any>[]} */ const grants = [];
  /** @type {Record<string, any>[]} */ const posts = [];
  /** @type {Record<string, any>[]} */ const follows = [];
  SEED_CLUBS.forEach((club, c) => {
    const cid = /** @type {(ReturnType<typeof seedIds>['clubs'])[number]} */ (ids.clubs.at(c));
    clubs.push({
      id: cid.clubId,
      college_id: where.collegeId,
      campus_id: where.campusId,
      name: club.name,
      name_normalised: club.name.toLowerCase(),
      category: club.category,
      about: club.about,
      how_to_join: club.howToJoin ?? '',
      recruiting: club.recruiting ?? false,
      founded_year: club.founded ?? null,
      faculty_name: club.faculty ?? null,
      faculty_verified: Boolean(club.faculty),
      status: club.unclaimed ? 'unclaimed' : 'active',
      demo: true,
      created_at: createdAt,
      updated_at: createdAt,
    });
    if (club.admin !== undefined) {
      grants.push({
        id: cid.adminGrantId,
        user_id: person(club.admin),
        club_id: cid.clubId,
        role: 'admin',
        title: club.title ?? null,
        starts_at: createdAt,
        expires_at: new Date(nowMs + 300 * DAY_MS),
      });
    }
    if (club.editor !== undefined) {
      grants.push({
        id: cid.editorGrantId,
        user_id: person(club.editor),
        club_id: cid.clubId,
        role: 'editor',
        title: 'Core team',
        starts_at: createdAt,
        expires_at: new Date(nowMs + 300 * DAY_MS),
      });
    }
    club.posts.forEach((body, p) => {
      const at = new Date(nowMs - (c * 7 + p * 5 + 1) * HOUR_MS);
      posts.push({
        id: cid.postIds.at(p),
        club_id: cid.clubId,
        college_id: where.collegeId,
        category: club.category,
        author_user_id: person(club.admin ?? 0),
        kind: 'update',
        body,
        audience: 'college',
        status: 'published',
        published_at: at,
        created_at: at,
        updated_at: at,
      });
    });
    for (const f of club.followers) {
      follows.push({
        club_id: cid.clubId,
        user_id: person(f),
        notify: (club.bells ?? []).includes(f),
        created_at: createdAt,
      });
    }
  });
  return { users, profiles, clubs, grants, posts, follows };
}

/**
 * Finds JIIT Noida and its Sector 62 campus, creating the college (and the "Noida" cluster) when
 * this database does not have it; the campuses trigger adds Sector 62 and Sector 128.
 * @param {import('postgres').TransactionSql} tx
 */
async function jiitSector62(tx) {
  const ids = seedIds();
  let [college] = await tx`SELECT id, cluster_id FROM platform.colleges
    WHERE ${JIIT_DOMAIN} = ANY (email_domains) ORDER BY created_at LIMIT 1`;
  if (!college) {
    await tx`INSERT INTO platform.campus_clusters (id, name, city)
      VALUES (${ids.clusterId}, 'Noida (dev seed)', 'Noida') ON CONFLICT DO NOTHING`;
    await tx`INSERT INTO platform.colleges (id, name, email_domains, cluster_id, city)
      VALUES (${ids.collegeId}, 'JIIT Noida', ${[JIIT_DOMAIN]}::text[], ${ids.clusterId}, 'Noida')`;
    college = { id: ids.collegeId, cluster_id: ids.clusterId };
  }
  const [campus] = await tx`SELECT id FROM platform.campuses
    WHERE college_id = ${college.id} AND slug = 'sector-62'`;
  if (!campus) throw new Error('JIIT Noida has no Sector 62 campus; run the migrations first');
  return { collegeId: college.id, clusterId: college.cluster_id, campusId: campus.id };
}

/**
 * Hosts a dev or test database runs on: this machine, Docker's private networks (testcontainers
 * in CI) and the Compose service names. Anything else (Render, Neon, a managed host) is refused.
 */
const LOCAL_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
  'host.docker.internal',
  'postgres',
  'db',
]);
const PRIVATE_IPV4 = /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

/** `host:port/database`, lower case, for comparing two URLs. @param {string} url */
function target(url) {
  try {
    const u = new URL(url);
    return `${u.hostname.toLowerCase()}:${u.port || '5432'}${u.pathname}`;
  } catch {
    return null;
  }
}

/**
 * Why the seed must not run here, or `null` when it may. Refuses NODE_ENV=production, the URL in
 * PRODUCTION_DATABASE_URL (when set), and any database host that is not local or private.
 * `CLUBS_SEED_ALLOW_HOST` names one more host a developer trusts (never a production one: the
 * other two checks still apply).
 * @param {{ NODE_ENV?: string, PRODUCTION_DATABASE_URL?: string, CLUBS_SEED_ALLOW_HOST?: string }} env
 * @param {{ host: string, port?: number | string, database?: string }} db
 * @returns {string | null}
 */
export function seedGuard(env, db) {
  if (env.NODE_ENV === 'production') {
    return 'refusing to run with NODE_ENV=production: this is a dev seed';
  }
  const host = String(db.host).toLowerCase();
  const here = `${host}:${db.port ?? 5432}/${db.database ?? ''}`;
  if (env.PRODUCTION_DATABASE_URL && target(env.PRODUCTION_DATABASE_URL) === here) {
    return 'refusing to run against PRODUCTION_DATABASE_URL';
  }
  const allowed =
    LOCAL_HOSTS.has(host) ||
    PRIVATE_IPV4.test(host) ||
    host === env.CLUBS_SEED_ALLOW_HOST?.toLowerCase();
  if (!allowed) {
    return `refusing to run against ${host}: only local or private database hosts (set CLUBS_SEED_ALLOW_HOST to trust one more)`;
  }
  return null;
}

/** Throws when `sql` points somewhere the seed must not touch. @param {import('postgres').Sql} sql */
function assertSafe(sql) {
  const o = /** @type {any} */ (sql).options ?? {};
  /** @type {string[]} */ const host = Array.isArray(o.host) ? o.host : [o.host];
  /** @type {(number | string)[]} */ const port = Array.isArray(o.port) ? o.port : [o.port];
  host.forEach((h, i) => {
    const refusal = seedGuard(process.env, {
      host: h,
      port: port.at(i) ?? port.at(0),
      database: o.database,
    });
    if (refusal) throw new Error(refusal);
  });
}

/**
 * Adds the seed. Idempotent: rows that already exist are left as they are.
 * @param {import('postgres').Sql} sql
 * @param {Date} [now]
 * @param {{ collegeId: string, campusId: string, clusterId: string }} [at]  Another college and
 *   campus (the web e2e seeds the college of the person it signs up); default JIIT Sector 62.
 */
export async function addClubsSeed(sql, now = new Date(), at = undefined) {
  assertSafe(sql);
  return sql.begin(async (tx) => {
    const where = at ?? (await jiitSector62(tx));
    const rows = buildSeedRows(where, now);
    /** @param {string} table @param {Record<string, any>[]} batch */
    const put = async (table, batch) => {
      if (batch.length === 0) return;
      const [schema, name] = table.split('.');
      await tx`INSERT INTO ${tx(/** @type {string} */ (schema))}.${tx(/** @type {string} */ (name))} ${tx(batch)} ON CONFLICT DO NOTHING`;
    };
    await put('identity.users', rows.users);
    await put('profiles.profiles', rows.profiles);
    await put('clubs.clubs', rows.clubs);
    await put('clubs.grants', rows.grants);
    await put('clubs.posts', rows.posts);
    await put('clubs.follows', rows.follows);
    return { ...where, rows };
  });
}

/**
 * Deletes every row that points at a seed id (users, clubs, posts, follows, and anything the
 * app wrote about them since).
 * @param {import('postgres').Sql} sql
 */
export async function removeClubsSeed(sql) {
  assertSafe(sql);
  return removeRowsByIds(sql, seedIds().all);
}

/** CLI: `node scripts/clubs-dev-seed.js add|remove`. */
async function main() {
  const command = process.argv[2] ?? 'add';
  if (command !== 'add' && command !== 'remove') {
    throw new Error('usage: node scripts/clubs-dev-seed.js add|remove');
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
  const out = (/** @type {string} */ line) => process.stdout.write(`${line}\n`);
  try {
    if (command === 'remove') {
      const { deleted, skipped } = await removeClubsSeed(sql);
      out(`removed ${deleted} seed row(s)`);
      if (skipped.length > 0) out(`left in place (append-only tables): ${skipped.join(', ')}`);
      return;
    }
    const { rows, collegeId, campusId } = await addClubsSeed(sql);
    out(
      `JIIT Noida (${collegeId}), Sector 62 (${campusId}): ${rows.users.length} students, ` +
        `${rows.clubs.length} clubs (1 unclaimed), ${rows.posts.length} posts, ` +
        `${rows.follows.length} follows`,
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write(
      `clubs seed failed: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    process.exitCode = 1;
  });
}
