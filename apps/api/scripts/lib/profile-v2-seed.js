// @ts-check
import {
  COURSE_IDS,
  DIET,
  DRINKING,
  INTEREST_GROUPS,
  LANGUAGE_IDS,
  LOOKING_FOR,
  PROMPT_IDS,
  RELATIONSHIP_STYLES,
  SMOKING,
  STATE_CODES,
  WORKOUT,
} from '@vouch/contracts';

/**
 * Realistic Profile v2 data for synthetic users (Phase 16, ADR 0049). Uses its own random
 * stream (seeded from the user's index), so the ids and rows the older seed produces never
 * change. Distributions are plausible for Indian college students, not measured.
 * @typedef {import('./prng.js').Prng} Prng
 */

/** @template T @param {Prng} prng @param {readonly (readonly [T, number])[]} table */
function weighted(prng, table) {
  const total = table.reduce((sum, [, w]) => sum + w, 0);
  let roll = prng.int(1, total);
  for (const [value, weight] of table) {
    roll -= weight;
    if (roll <= 0) return value;
  }
  return /** @type {T} */ (table[0]?.[0]);
}

const BIOS = [
  'Final-year student who plans trips nobody asked for and finishes about half of them.',
  'Chai over coffee, always. Looking for someone to argue about movies with at midnight.',
  'I code by day, play badminton by evening and overthink dinner plans all night long.',
  'Hostel food survivor, amateur photographer, and the friend who always has a spare charger.',
  'Big on weekend trips, small on small talk. Tell me about the last book you really loved.',
  'Music is on from the moment I wake up. My playlists are better than my study schedule.',
  'Trying to learn guitar, cook one dish properly and wake up before eight. Progress is slow.',
  'Cricket fan, reluctant gym-goer, and the person in the group who knows every canteen menu.',
];
const ANSWERS = [
  'A long walk, a plate of momos and no plans at all.',
  'Someone who can laugh at their own jokes and mine too.',
  'Send me a good song and I will send you a better one.',
  'Being on time, being kind, and remembering small things.',
  'Sunday means sleeping in, then chai, then a very ambitious to-do list.',
  'I can find the best street food in any city within an hour.',
  'Ask me about my last trek, I will not stop for a while.',
  'Honestly, a person who texts back and shows up when they say.',
];

/**
 * @param {Prng} prng
 * @param {{ gender: number }} base
 */
export function profileV2(prng, base) {
  void base;
  // Interests: favour two or three groups, plus a couple from anywhere.
  const groups = INTEREST_GROUPS;
  const favourite = [prng.pick(groups), prng.pick(groups), prng.pick(groups)];
  const wanted = weighted(prng, [
    [3, 8],
    [4, 18],
    [5, 22],
    [6, 20],
    [7, 14],
    [8, 9],
    [9, 5],
    [10, 4],
  ]);
  /** @type {Set<number>} */
  const interests = new Set();
  while (interests.size < wanted) {
    const group = prng.int(1, 10) <= 7 ? prng.pick(favourite) : prng.pick(groups);
    interests.add(prng.pick(group.interests).id);
  }

  const lookingFor = weighted(prng, [
    [LOOKING_FOR[0], 40],
    [LOOKING_FOR[2], 30],
    [LOOKING_FOR[1], 15],
    [LOOKING_FOR[3], 15],
  ]);
  const hasStyle = prng.int(1, 100) <= 40;
  const relationshipStyle = hasStyle
    ? weighted(prng, [
        [RELATIONSHIP_STYLES[0], 62],
        [RELATIONSHIP_STYLES[5], 14],
        [RELATIONSHIP_STYLES[4], 10],
        [RELATIONSHIP_STYLES[1], 6],
        [RELATIONSHIP_STYLES[2], 3],
        [RELATIONSHIP_STYLES[3], 1],
        [RELATIONSHIP_STYLES[6], 4],
      ])
    : null;
  const visibility = hasStyle
    ? weighted(prng, [
        ['profile', 40],
        ['matching_only', 40],
        ['hidden', 20],
      ])
    : null;

  const answered = (/** @type {number} */ pct) => prng.int(1, 100) <= pct;
  const drinking = answered(80)
    ? weighted(prng, [
        [DRINKING[0], 45],
        [DRINKING[1], 38],
        [DRINKING[2], 5],
        [DRINKING[3], 12],
      ])
    : null;
  const smoking = answered(80)
    ? weighted(prng, [
        [SMOKING[0], 68],
        [SMOKING[1], 14],
        [SMOKING[2], 4],
        [SMOKING[3], 14],
      ])
    : null;
  const workout = answered(75)
    ? weighted(prng, [
        [WORKOUT[0], 25],
        [WORKOUT[1], 45],
        [WORKOUT[2], 30],
      ])
    : null;
  const diet = answered(80)
    ? weighted(prng, [
        [DIET[0], 35],
        [DIET[1], 8],
        [DIET[2], 45],
        [DIET[3], 4],
        [DIET[4], 3],
        [DIET[5], 5],
      ])
    : null;

  /** @type {Set<number>} */
  const languages = new Set();
  if (answered(85)) {
    languages.add(2);
    if (answered(80)) languages.add(1);
    while (languages.size < prng.int(1, 4)) languages.add(prng.pick(LANGUAGE_IDS));
  }

  // Dealbreakers only on fields that carry a real answer (ADR 0052).
  /** @type {string[]} */
  const dealbreakers = [];
  if (answered(15)) {
    const candidates = [
      ['looking_for', lookingFor],
      ['relationship_style', visibility === 'hidden' ? null : relationshipStyle],
      ['smoking', smoking],
      ['diet', diet],
    ].filter(
      ([, v]) =>
        v && !['prefer_not', 'prefer_not_to_say', 'not_sure'].includes(/** @type {string} */ (v)),
    );
    for (const [field] of candidates) {
      if (dealbreakers.length < prng.int(1, 2)) dealbreakers.push(/** @type {string} */ (field));
    }
  }

  const answerCount = weighted(prng, [
    [1, 30],
    [2, 45],
    [3, 25],
  ]);
  /** @type {Set<number>} */
  const promptIds = new Set();
  while (promptIds.size < answerCount) promptIds.add(prng.pick(PROMPT_IDS));

  return {
    columns: {
      looking_for: lookingFor,
      relationship_style: relationshipStyle,
      relationship_style_visibility: visibility,
      interests: [...interests],
      drinking,
      smoking,
      workout,
      diet,
      languages: [...languages],
      home_state: answered(80) ? prng.pick(STATE_CODES) : null,
      height_cm: answered(60) ? prng.int(150, 190) : null,
      course: answered(75) ? prng.pick(COURSE_IDS) : null,
      dealbreakers,
      bio: prng.pick(BIOS),
      onboarding_step: 12,
    },
    prompts: {
      items: [...promptIds].map((promptId) => ({ promptId, answer: prng.pick(ANSWERS) })),
    },
  };
}
