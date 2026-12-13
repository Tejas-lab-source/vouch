// @ts-check
import { createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import sharp from 'sharp';
import { z } from 'zod';
import { createPrng } from './lib/prng.js';
import { profileV2 } from './lib/profile-v2-seed.js';
import { uuidv7From } from '../src/platform/ids.js';
import { createS3Storage } from '../src/modules/media/adapters/storage/s3.js';

/**
 * Demo data for looking at the product with real-looking content (`pnpm --filter @vouch/api
 * demo:add` / `demo:remove`). Every demo person says so in their bio and on their photos.
 *
 * The rows are built around one real member (the "viewer", by default the earliest member):
 * profiles that fit their preferences, likes they received, matches with chats, gossip posts,
 * clubs with feed posts and events, all in the viewer's college.
 *
 * Every demo id comes from a fixed random stream, so `remove` recomputes the same ids and
 * deletes every row in the database that points at one of them, without a tracking table.
 */

const SEED = 20261211;
/**
 * @typedef {{ user_id: string, name: string, gender: number, interested_in: number[], college_id: string, cluster_id: string, min_age: number, max_age: number, age: number, city: string }} Viewer
 */

/** Ids are derived from this fixed time, so they never change between runs. */
const ID_TIME_MS = Date.UTC(2026, 11, 1);
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** Not a secret: demo people need a stable key so their email_hmac is repeatable and unique. */
const DEMO_HMAC_KEY = 'vouch-demo-data-key';
const DEMO_LABEL = 'Demo profile, not a real person.';

export const DEMO_COUNTS = Object.freeze({
  people: 16,
  likesIn: 6,
  matches: 3,
  gossip: 8,
  clubs: 3,
  events: 4,
});

const NAMES = [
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
];
const COLOURS = [
  ['#ff7a59', '#ffb36b'],
  ['#6c5ce7', '#a29bfe'],
  ['#00b894', '#55efc4'],
  ['#0984e3', '#74b9ff'],
  ['#e84393', '#fd79a8'],
  ['#fdcb6e', '#e17055'],
  ['#2d3436', '#636e72'],
  ['#00cec9', '#81ecec'],
];
const CHATS = [
  ['Hey! Your trek story in the prompt got me curious', 'Haha it was a disaster, ask me anything'],
  ['Okay but which canteen has the best maggi?', 'The one near the library, no contest'],
  ['You also like badminton? Evening game sometime?', 'Yes! Thursday after 6 works for me'],
];
const CHAT_FOLLOW_UPS = [
  'Sounds good 😄',
  'Deal. I will bring the shuttle',
  'See you then!',
  'Haha okay, you are on',
];
const GOSSIP = [
  'Whoever plays guitar on the 3rd floor at midnight: you are getting better, keep going 🎸',
  'The canteen samosa price went up again and nobody is talking about it.',
  'Library AC finally fixed. Exam season can begin now.',
  'Someone left a whole box of chocolates in the lab with a note saying "for whoever needs it". Legend.',
  'Is it just me or does every group project have one person who vanishes till the final day?',
  'Spotted: the cutest stray dog outside the main gate. Someone please name him.',
  'Fest prep has started and the auditorium already smells like paint and stress.',
  'Hot take: the 8 am lecture is the best time to get your attendance up. Nobody else shows up.',
];
const NICKNAMES = [
  'Night Owl',
  'Mr. Maggi',
  'Library Ghost',
  'Canteen Queen',
  'Assignment Ninja',
  'Chai Wali Didi',
  'Silent Coder',
  'Exam Warrior',
];
const REACTIONS = ['laugh', 'fire', 'wow', 'coffee', 'eyes'];
const CLUBS = [
  {
    name: 'Code Circle (demo)',
    category: 'tech',
    about: 'Weekly coding meetups, hackathon teams and late-night debugging. Demo club.',
    posts: [
      'Our DSA practice sessions start this Saturday in Lab 2. Beginners very welcome!',
      'Huge congratulations to our team for reaching the hackathon finals 🎉',
    ],
    event: { title: 'Hack Night', venue: 'Computer Lab 2', days: 5 },
  },
  {
    name: 'Rhythm Crew (demo)',
    category: 'dance_music',
    about: 'Hip-hop, contemporary and Bollywood. Auditions every semester. Demo club.',
    posts: ['Auditions for the fest team are open. Come with one song you love dancing to.'],
    event: { title: 'Open Dance Workshop', venue: 'Auditorium', days: 8 },
  },
  {
    name: 'Shutterbugs (demo)',
    category: 'cultural',
    about: 'Photography walks, editing sessions and campus exhibitions. Demo club.',
    posts: [
      'Photo walk this Sunday morning. Meet at the main gate at 7 with any camera, phones count.',
      'Our campus exhibition picks are up on Instagram. Thank you for 200 entries!',
    ],
    event: null,
  },
];
const EVENTS = [
  {
    category: 'chai_meetup',
    title: 'Evening chai and conversation',
    description: 'Grab a cup of chai and meet new people from campus. No agenda, just good talk.',
    days: 2,
    hours: 2,
    capacity: 12,
    cost: null,
  },
  {
    category: 'badminton',
    title: 'Doubles badminton, all levels',
    description: 'Friendly doubles games. Rackets available, bring your own shuttle if you can.',
    days: 3,
    hours: 2,
    capacity: 8,
    cost: 50,
  },
  {
    category: 'movie_night',
    title: 'Movie night: classic Bollywood',
    description: 'Projector, snacks and a vote on the movie when we start. Come early for seats.',
    days: 6,
    hours: 3,
    capacity: 30,
    cost: null,
  },
  {
    category: 'study_group',
    title: 'Exam prep study group',
    description: 'Quiet study with breaks every hour. Bring your notes and questions.',
    days: 4,
    hours: 3,
    capacity: 10,
    cost: null,
  },
];

/**
 * @param {import('./lib/prng.js').Prng} prng
 */
const nextId = (prng) => uuidv7From(ID_TIME_MS, prng.bytes(10));

/**
 * Every demo id, from the fixed seed only. `remove` deletes rows pointing at any of these.
 */
export function demoIds() {
  const prng = createPrng(SEED);
  const people = Array.from({ length: DEMO_COUNTS.people }, () => ({
    userId: nextId(prng),
    publicId: Buffer.from(prng.bytes(16)).toString('base64url'),
    photoIds: [nextId(prng), nextId(prng)],
    photoKeys: [
      Buffer.from(prng.bytes(16)).toString('base64url'),
      Buffer.from(prng.bytes(16)).toString('base64url'),
    ],
  }));
  const matches = Array.from({ length: DEMO_COUNTS.matches }, () => ({
    matchId: nextId(prng),
    conversationId: nextId(prng),
  }));
  const gossip = Array.from({ length: DEMO_COUNTS.gossip }, () => nextId(prng));
  const clubs = CLUBS.map((club) => ({
    clubId: nextId(prng),
    grantId: nextId(prng),
    postIds: club.posts.map(() => nextId(prng)),
    eventPostId: nextId(prng),
  }));
  const events = Array.from({ length: DEMO_COUNTS.events }, () => nextId(prng));
  const localityId = nextId(prng);
  const all = [
    ...people.flatMap((p) => [p.userId, ...p.photoIds]),
    ...matches.flatMap((m) => [m.matchId, m.conversationId]),
    ...gossip,
    ...clubs.flatMap((c) => [c.clubId, c.grantId, ...c.postIds, c.eventPostId]),
    ...events,
    localityId,
  ];
  return { people, matches, gossip, clubs, events, localityId, all };
}

/** @param {string} a @param {string} b */
const ordered = (a, b) => (a < b ? [a, b] : [b, a]);

/**
 * One demo photo: a gradient with the person's initial and a DEMO badge.
 * @param {string} name @param {string[]} colours @param {number} variant
 * @param {number} width @param {number} height
 */
export async function demoPhoto(name, colours, variant, width, height) {
  const [from, to] = variant === 0 ? colours : [...colours].reverse();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>
  <rect width="1080" height="1350" fill="url(#g)"/>
  <circle cx="${variant === 0 ? 540 : 300}" cy="${variant === 0 ? 600 : 420}" r="300" fill="#ffffff" fill-opacity="0.18"/>
  <text x="540" y="760" font-family="DejaVu Sans, Arial, sans-serif" font-size="360" font-weight="700"
    fill="#ffffff" text-anchor="middle">${name.slice(0, 1)}</text>
  <rect x="380" y="1120" width="320" height="110" rx="55" fill="#000000" fill-opacity="0.35"/>
  <text x="540" y="1197" font-family="DejaVu Sans, Arial, sans-serif" font-size="64" font-weight="700"
    fill="#ffffff" text-anchor="middle">DEMO</text>
</svg>`;
  return sharp(Buffer.from(svg)).resize(width, height).webp({ quality: 80 }).toBuffer();
}

/**
 * Finds the member the demo is built around: `viewerId` if given, else the earliest active
 * member with a finished profile who is not a demo person.
 * @param {import('postgres').Sql} sql @param {string[]} demo @param {string | undefined} [viewerId]
 * @returns {Promise<Viewer | null>}
 */
export async function findViewer(sql, demo, viewerId) {
  const [row] = await sql`
    SELECT p.user_id, p.name, p.gender, p.interested_in, p.college_id, p.cluster_id,
      p.min_age, p.max_age, date_part('year', age(p.birth_date))::int AS age, c.city
    FROM profiles.profiles p
    JOIN identity.users u ON u.id = p.user_id AND u.status = 'active'
    JOIN platform.colleges c ON c.id = p.college_id
    WHERE p.status = 'active' AND p.onboarding_completed_at IS NOT NULL
      AND NOT (p.user_id = ANY(${demo}::uuid[]))
      AND (${viewerId ?? null}::uuid IS NULL OR p.user_id = ${viewerId ?? null}::uuid)
    ORDER BY u.created_at, u.id
    LIMIT 1`;
  return /** @type {Viewer | null} */ (/** @type {unknown} */ (row ?? null));
}

/**
 * Builds every demo row for one viewer. Pure: no database or storage access.
 * @param {Viewer} viewer
 * @param {Date} now
 */
export function buildDemoRows(viewer, now) {
  const ids = demoIds();
  const prng = createPrng(SEED + 1);
  const nowMs = now.getTime();
  const createdAt = new Date(ID_TIME_MS);
  const minAge = Math.max(18, viewer.min_age);
  const maxAge = Math.max(minAge, Math.min(viewer.max_age, 26));
  const genders = viewer.interested_in.length > 0 ? viewer.interested_in : [0, 1];

  /** @type {Record<string, any>[]} */ const users = [];
  /** @type {Record<string, any>[]} */ const profiles = [];
  /** @type {Record<string, any>[]} */ const sections = [];
  /** @type {Record<string, any>[]} */ const photos = [];
  /** @type {{ key: string, name: string, colours: string[], variant: number, width: number, height: number }[]} */
  const images = [];

  ids.people.forEach((person, i) => {
    const name = NAMES[i % NAMES.length] ?? 'Demo';
    const gender = genders[i % genders.length] ?? 0;
    const age = prng.int(minAge, maxAge);
    const birthDate = new Date(
      Date.UTC(now.getUTCFullYear() - age - 1, prng.int(0, 11), prng.int(1, 28)),
    )
      .toISOString()
      .slice(0, 10);
    const v2 = profileV2(createPrng(SEED + 100 + i), { gender });
    users.push({
      id: person.userId,
      public_id: person.publicId,
      college_id: viewer.college_id,
      email_hmac: createHmac('sha256', DEMO_HMAC_KEY).update(`demo${i}@demo.invalid`).digest(),
      status: 'active',
      birth_date: birthDate,
      grad_year: now.getUTCFullYear() + prng.int(1, 3),
      created_at: createdAt,
      updated_at: createdAt,
    });
    profiles.push({
      ...v2.columns,
      bio: `${DEMO_LABEL} ${v2.columns.bio}`.slice(0, 500),
      onboarding_completed_at: createdAt,
      visibility_mode: 'public',
      privacy_chosen_at: createdAt,
      user_id: person.userId,
      college_id: viewer.college_id,
      cluster_id: viewer.cluster_id,
      name,
      gender,
      interested_in: [...new Set([viewer.gender, ...(prng.int(1, 4) === 1 ? [0, 1] : [])])],
      birth_date: birthDate,
      min_age: 18,
      max_age: Math.max(30, viewer.age + 2),
      status: 'active',
      last_active_at: new Date(nowMs - prng.int(5, 600) * 60_000),
      created_at: createdAt,
      updated_at: createdAt,
    });
    sections.push({
      user_id: person.userId,
      type: 'prompts',
      schema_version: 1,
      data: v2.prompts,
      position: 0,
      updated_at: createdAt,
    });
    const colours = COLOURS[i % COLOURS.length] ?? ['#888888', '#bbbbbb'];
    person.photoIds.forEach((photoId, position) => {
      const key = person.photoKeys.at(position);
      const key1080 = `photos/${key}/${photoId}_1080.webp`;
      const key400 = `photos/${key}/${photoId}_400.webp`;
      photos.push({
        id: photoId,
        user_id: person.userId,
        upload_id: photoId,
        status: 'approved',
        position,
        key_1080: key1080,
        key_400: key400,
        created_at: createdAt,
        updated_at: createdAt,
      });
      images.push({ key: key1080, name, colours, variant: position, width: 1080, height: 1350 });
      images.push({ key: key400, name, colours, variant: position, width: 400, height: 500 });
    });
  });

  const people = ids.people.map((p) => p.userId);
  /** @param {number} i */
  const person = (i) => /** @type {string} */ (people[i % people.length]);

  // Likes the viewer received but has not answered (the Likes tab), then matches with chats.
  /** @type {Record<string, any>[]} */ const swipes = [];
  for (let i = 0; i < DEMO_COUNTS.likesIn; i += 1) {
    swipes.push({
      swiper_id: person(i),
      target_id: viewer.user_id,
      direction: 1,
      created_at: new Date(nowMs - (i + 1) * 3 * HOUR_MS),
    });
  }
  /** @type {Record<string, any>[]} */ const matches = [];
  /** @type {Record<string, any>[]} */ const conversations = [];
  /** @type {Record<string, any>[]} */ const messages = [];
  /** @type {Record<string, any>[]} */ const cursors = [];
  ids.matches.forEach((m, i) => {
    const other = person(DEMO_COUNTS.likesIn + i);
    const [low, high] = ordered(viewer.user_id, other);
    const matchedAt = new Date(nowMs - (i + 1) * DAY_MS);
    swipes.push(
      { swiper_id: other, target_id: viewer.user_id, direction: 1, created_at: matchedAt },
      { swiper_id: viewer.user_id, target_id: other, direction: 1, created_at: matchedAt },
    );
    matches.push({ id: m.matchId, user_low: low, user_high: high, created_at: matchedAt });
    const lines = [
      [other, CHATS[i % CHATS.length]?.[0]],
      [viewer.user_id, CHATS[i % CHATS.length]?.[1]],
      [other, CHAT_FOLLOW_UPS[i % CHAT_FOLLOW_UPS.length]],
    ];
    lines.forEach(([sender, body], index) => {
      messages.push({
        conversation_id: m.conversationId,
        seq: index + 1,
        sender_id: sender,
        client_msg_id: uuidv7From(ID_TIME_MS, prng.bytes(10)),
        kind: 'text',
        body,
        created_at: new Date(matchedAt.getTime() + (index + 1) * 20 * 60_000),
      });
    });
    conversations.push({
      id: m.conversationId,
      match_id: m.matchId,
      user_low: low,
      user_high: high,
      last_seq: lines.length,
      created_at: matchedAt,
    });
    cursors.push(
      {
        conversation_id: m.conversationId,
        user_id: viewer.user_id,
        last_read_seq: lines.length - 1,
        last_delivered_seq: lines.length,
      },
      {
        conversation_id: m.conversationId,
        user_id: other,
        last_read_seq: lines.length,
        last_delivered_seq: lines.length,
      },
    );
  });

  // Gossip: live posts with a few reactions.
  /** @type {Record<string, any>[]} */ const gossip = [];
  /** @type {Record<string, any>[]} */ const reactions = [];
  ids.gossip.forEach((postId, i) => {
    const liveAt = new Date(nowMs - (i * 5 + 2) * HOUR_MS);
    gossip.push({
      id: postId,
      college_id: viewer.college_id,
      author_id: person(i + 2),
      nickname: NICKNAMES[i % NICKNAMES.length],
      body: GOSSIP[i % GOSSIP.length],
      status: 'live',
      layer1_ok: true,
      layer1b_ok: true,
      layer2_ok: true,
      created_at: new Date(liveAt.getTime() - 10 * 60_000),
      live_at: liveAt,
      decided_at: liveAt,
      expires_at: new Date(nowMs + 6 * DAY_MS),
    });
    const count = prng.int(1, 6);
    for (let r = 0; r < count; r += 1) {
      reactions.push({
        post_id: postId,
        user_id: person(i + 3 + r),
        reaction: REACTIONS[(i + r) % REACTIONS.length],
        created_at: new Date(liveAt.getTime() + (r + 1) * 15 * 60_000),
      });
    }
  });

  // Clubs with feed posts (updates and one event each where set).
  /** @type {Record<string, any>[]} */ const clubs = [];
  /** @type {Record<string, any>[]} */ const grants = [];
  /** @type {Record<string, any>[]} */ const clubPosts = [];
  CLUBS.forEach((club, i) => {
    const cid = /** @type {(typeof ids.clubs)[number]} */ (ids.clubs.at(i));
    const author = person(i + 4);
    clubs.push({
      id: cid.clubId,
      college_id: viewer.college_id,
      name: club.name,
      name_normalised: club.name.toLowerCase(),
      category: club.category,
      about: club.about,
      demo: true,
      status: 'active',
      created_at: createdAt,
      updated_at: createdAt,
    });
    grants.push({
      id: cid.grantId,
      user_id: author,
      club_id: cid.clubId,
      starts_at: createdAt,
      expires_at: new Date(nowMs + 180 * DAY_MS),
    });
    const base = {
      club_id: cid.clubId,
      college_id: viewer.college_id,
      category: club.category,
      author_user_id: author,
      audience: 'college',
      status: 'published',
    };
    club.posts.forEach((body, p) => {
      const at = new Date(nowMs - (i * 9 + p * 4 + 1) * HOUR_MS);
      clubPosts.push({
        ...base,
        id: cid.postIds.at(p),
        kind: 'update',
        body,
        event_title: null,
        starts_at: null,
        ends_at: null,
        venue: null,
        published_at: at,
        created_at: at,
        updated_at: at,
      });
    });
    if (club.event) {
      const startsAt = new Date(nowMs + club.event.days * DAY_MS);
      const at = new Date(nowMs - (i + 1) * 2 * HOUR_MS);
      clubPosts.push({
        ...base,
        id: cid.eventPostId,
        kind: 'event',
        body: `Join us for ${club.event.title}. Everyone from campus is welcome.`,
        event_title: club.event.title,
        starts_at: startsAt,
        ends_at: new Date(startsAt.getTime() + 3 * HOUR_MS),
        venue: club.event.venue,
        published_at: at,
        created_at: at,
        updated_at: at,
      });
    }
  });

  // Events, hosted by two demo people, with a few approved attendees.
  const locality = { id: ids.localityId, city: viewer.city, name: 'Campus area (demo)' };
  const hostIds = [person(10), person(11)];
  const hosts = hostIds.map((userId) => ({
    user_id: userId,
    host_type: 'student_host',
    bio: `${DEMO_LABEL} I like bringing people together.`,
    categories: [],
    agreement_version: 'demo',
    approved_at: createdAt,
    created_at: createdAt,
  }));
  /** @type {Record<string, any>[]} */ const events = [];
  /** @type {Record<string, any>[]} */ const joins = [];
  ids.events.forEach((eventId, i) => {
    const e = /** @type {(typeof EVENTS)[number]} */ (EVENTS[i % EVENTS.length]);
    const startsAt = new Date(nowMs + e.days * DAY_MS);
    events.push({
      id: eventId,
      host_id: hostIds[i % hostIds.length],
      college_id: viewer.college_id,
      category: e.category,
      tier: 'low',
      title: e.title,
      description: `${e.description} (Demo event.)`,
      rules: 'Be kind, be on time, and tell the host if you cannot make it.',
      starts_at: startsAt,
      ends_at: new Date(startsAt.getTime() + e.hours * HOUR_MS),
      venue_type: 'public',
      locality_id: locality.id,
      area: locality.name,
      city: locality.city,
      public_address: 'Main campus, near the central lawn',
      capacity: e.capacity,
      cost_kind: e.cost ? 'at_venue' : 'free',
      cost_amount: e.cost,
      audience: 'my_college',
      auto_approve: true,
      status: 'live',
      approved_by: 'auto',
      created_at: createdAt,
      updated_at: createdAt,
    });
    const going = prng.int(2, 5);
    for (let g = 0; g < going; g += 1) {
      joins.push({
        event_id: eventId,
        user_id: person(i * 3 + g + 1),
        status: 'approved',
        requested_at: new Date(nowMs - (g + 1) * HOUR_MS),
        decided_at: new Date(nowMs - (g + 1) * HOUR_MS),
      });
    }
  });

  return {
    ids,
    users,
    profiles,
    sections,
    photos,
    images,
    swipes,
    matches,
    conversations,
    messages,
    cursors,
    gossip,
    reactions,
    clubs,
    grants,
    clubPosts,
    locality,
    hosts,
    events,
    joins,
  };
}

/**
 * Writes the demo rows. Idempotent: rows that already exist are left as they are.
 * @param {import('postgres').Sql} sql
 * @param {ReturnType<typeof buildDemoRows>} rows
 */
export async function insertDemoRows(sql, rows) {
  await sql.begin(async (tx) => {
    /** @param {string} table @param {Record<string, any>[]} batch */
    const put = async (table, batch) => {
      if (batch.length === 0) return;
      const [schema, name] = table.split('.');
      await tx`INSERT INTO ${tx(/** @type {string} */ (schema))}.${tx(/** @type {string} */ (name))} ${tx(batch)} ON CONFLICT DO NOTHING`;
    };
    await put('identity.users', rows.users);
    await put('profiles.profiles', rows.profiles);
    await put(
      'profiles.profile_sections',
      rows.sections.map((s) => ({ ...s, data: tx.json(s.data) })),
    );
    await put('profiles.photos', rows.photos);
    await put('matching.swipes', rows.swipes);
    await put('matching.matches', rows.matches);
    await put('chat.conversations', rows.conversations);
    await put('chat.messages', rows.messages);
    await put('chat.read_cursors', rows.cursors);
    await put('gossip.posts', rows.gossip);
    await put('gossip.reactions', rows.reactions);
    await put('clubs.clubs', rows.clubs);
    await put('clubs.grants', rows.grants);
    await put('clubs.posts', rows.clubPosts);
    const [locality] = await tx`SELECT id FROM events.localities
      WHERE city = ${rows.locality.city} AND name = ${rows.locality.name}`;
    if (!locality) await put('events.localities', [rows.locality]);
    const localityId = locality?.id ?? rows.locality.id;
    await put('events.hosts', rows.hosts);
    await put(
      'events.events',
      rows.events.map((e) => ({ ...e, locality_id: localityId })),
    );
    await put('events.joins', rows.joins);
  });
}

/**
 * Deletes every row that points at a demo id, in any table, in one transaction. Tables are
 * found from the catalogue, so rows the app wrote later (the viewer's swipes on demo people,
 * their messages, notifications) go too. Tables that refuse a delete (append-only audit
 * tables) are skipped and listed. Repeats passes so foreign keys without a cascade resolve.
 * @param {import('postgres').Sql} sql
 * @returns {Promise<{ deleted: number, skipped: string[] }>}
 */
export async function removeDemoRows(sql) {
  const { all } = demoIds();
  const columns = await sql`
    SELECT n.nspname AS schema, c.relname AS table, a.attname AS column
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition
      AND a.attnum > 0 AND NOT a.attisdropped AND a.atttypid = 'uuid'::regtype
      AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'public')
      AND n.nspname NOT LIKE 'pg_%'
    ORDER BY n.nspname, c.relname, a.attname`;
  let deleted = 0;
  /** @type {Set<string>} */
  const failed = new Set();
  await sql.begin(async (tx) => {
    for (let pass = 0; pass < 5; pass += 1) {
      let progress = 0;
      failed.clear();
      for (const { schema, table, column } of columns) {
        try {
          const result = await tx.savepoint(
            (sp) =>
              sp`DELETE FROM ${sp(schema)}.${sp(table)} WHERE ${sp(column)} = ANY(${all}::uuid[])`,
          );
          progress += result.count;
        } catch {
          failed.add(`${schema}.${table}.${column}`);
        }
      }
      deleted += progress;
      if (progress === 0) break;
    }
  });
  return { deleted, skipped: [...failed] };
}

const baseEnv = z.object({ DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }) });
const storageEnv = z.object({
  R2_ENDPOINT: z.url().optional(),
  R2_ACCOUNT_ID: z.string().min(1).optional(),
  R2_REGION: z.string().min(1).default('auto'),
  R2_ACCESS_KEY_ID: z.string().min(1),
  R2_SECRET_ACCESS_KEY: z.string().min(1),
  R2_BUCKET: z.string().min(1),
});

export const PRODUCTION_OVERRIDE_FLAG = '--i-know-this-is-production';

/**
 * Demo rows must never be added to production, and removing them there needs a deliberate
 * flag (the owner runs `pnpm --filter @vouch/api demo:remove -- --i-know-this-is-production`).
 * Returns an error message when the run must stop, or `null` when it may go ahead.
 * @param {string | undefined} command
 * @param {{ NODE_ENV?: string }} env
 * @param {readonly string[]} args
 */
export function productionGuard(command, env, args) {
  if (env.NODE_ENV !== 'production') return null;
  if (command === 'remove' && args.includes(PRODUCTION_OVERRIDE_FLAG)) return null;
  if (command === 'remove') {
    return `refusing to run against production (NODE_ENV=production); pass ${PRODUCTION_OVERRIDE_FLAG} to remove demo rows`;
  }
  return 'refusing to add demo data to production (NODE_ENV=production); only remove is allowed there';
}

/**
 * CLI: `node scripts/demo-data.js add|remove`. `DEMO_VIEWER_ID` picks the member to build
 * around (default: the earliest member). `add` also needs the R2_* storage settings.
 */
async function main() {
  const command = process.argv[2];
  if (command !== 'add' && command !== 'remove') {
    throw new Error('usage: node scripts/demo-data.js add|remove');
  }
  const refusal = productionGuard(command, process.env, process.argv.slice(3));
  if (refusal) throw new Error(refusal);
  const { DATABASE_URL } = baseEnv.parse(process.env);
  const sql = postgres(DATABASE_URL, { max: 1, connect_timeout: 15, onnotice: () => {} });
  const out = (/** @type {string} */ line) => process.stdout.write(`${line}\n`);
  try {
    if (command === 'remove') {
      const { deleted, skipped } = await removeDemoRows(sql);
      out(`removed ${deleted} demo row(s)`);
      if (skipped.length > 0)
        out(`left in place (tables that refuse deletes): ${skipped.join(', ')}`);
      out('photo files stay in storage under their random keys; nothing links to them any more');
      return;
    }
    const storageConfig = storageEnv.parse(process.env);
    const viewer = await findViewer(sql, demoIds().all, process.env.DEMO_VIEWER_ID || undefined);
    if (!viewer) throw new Error('no member with a finished profile found; sign up first');
    out(`building demo data around ${viewer.name} (user ${viewer.user_id})`);
    const rows = buildDemoRows(viewer, new Date());
    const storage = createS3Storage({
      endpoint: storageConfig.R2_ENDPOINT,
      accountId: storageConfig.R2_ACCOUNT_ID,
      region: storageConfig.R2_REGION,
      accessKeyId: storageConfig.R2_ACCESS_KEY_ID,
      secretAccessKey: storageConfig.R2_SECRET_ACCESS_KEY,
      bucket: storageConfig.R2_BUCKET,
    });
    for (const image of rows.images) {
      const body = await demoPhoto(
        image.name,
        image.colours,
        image.variant,
        image.width,
        image.height,
      );
      await storage.write(image.key, body, {
        contentType: 'image/webp',
        cacheControl: 'public, max-age=31536000, immutable',
      });
    }
    out(`uploaded ${rows.images.length} photo files`);
    await insertDemoRows(sql, rows);
    out(
      `added ${rows.users.length} demo people, ${DEMO_COUNTS.likesIn} likes, ${rows.matches.length} chats, ` +
        `${rows.gossip.length} gossip posts, ${rows.clubs.length} clubs (${rows.clubPosts.length} posts), ` +
        `${rows.events.length} events`,
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write(`demo-data failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  });
}
