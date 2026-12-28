// @ts-check
import { sameLifestyleFields, sharedItems } from './profile-scores.js';

/**
 * "Why am I seeing this?" (Phase 17, ADR 0059). Up to two reasons, in this order of
 * usefulness, each built ONLY from things that are on both people's cards. Never: that someone
 * liked you, how likely a like back is, anything learned from swipes, a hidden or
 * matching-only field (so never the relationship style), a dealbreaker, or that the card is an
 * exploration slot. The `kind`s are the contract's `DeckReason`.
 * @param {import('../ports.js').Viewer} viewer
 * @param {import('../ports.js').Candidate} candidate
 * @param {{ now: Date, newUserDays: number }} context
 * @returns {Array<Record<string, any>>}
 */
export function reasonsFor(viewer, candidate, { now, newUserDays }) {
  /** @type {Array<Record<string, any>>} */
  const found = [];
  const interests = sharedItems(viewer.interests, candidate.interests);
  if (interests.length > 0)
    found.push({ kind: 'shared_interests', interests: interests.slice(0, 2) });
  if (viewer.lookingFor && viewer.lookingFor === candidate.lookingFor) {
    found.push({ kind: 'same_looking_for', value: viewer.lookingFor });
  }
  const languages = sharedItems(viewer.languages, candidate.languages);
  if (languages.length > 0)
    found.push({ kind: 'shared_language', languages: languages.slice(0, 2) });
  if (viewer.course && viewer.course === candidate.course) {
    found.push({ kind: 'same_course', course: viewer.course });
  }
  const lifestyle = sameLifestyleFields(viewer, candidate);
  if (lifestyle.length > 0) found.push({ kind: 'shared_lifestyle', fields: lifestyle });
  // Phase 30 (A3): a claimed college (a face-verified account) is never a reason or a label.
  const bothStudents = viewer.studentVerified !== false && candidate.studentVerified !== false;
  if (bothStudents && viewer.collegeId && viewer.collegeId === candidate.collegeId)
    found.push({ kind: 'same_college' });
  const ageDays = (now.getTime() - Date.parse(candidate.createdAt)) / 86_400_000;
  if (ageDays < newUserDays) found.push({ kind: 'new_here' });
  // Phase 24 (ADR 0113): "same campus" only when both share a home cluster; a visitor (or a
  // viewer who is visiting) is not on the same campus.
  const sameHome =
    !viewer.clusterId || !candidate.clusterId || viewer.clusterId === candidate.clusterId;
  if (found.length === 0 && sameHome && bothStudents) found.push({ kind: 'same_campus' });
  return found.slice(0, 2);
}

/** The kinds a reason may have: a test compares this with the contract. */
export const REASON_KINDS = Object.freeze([
  'shared_interests',
  'same_looking_for',
  'shared_language',
  'same_course',
  'shared_lifestyle',
  'same_college',
  'new_here',
  'same_campus',
]);

const LIFESTYLE_CODES = /** @type {const} */ ({
  drinking: 'd',
  smoking: 's',
  workout: 'w',
  diet: 'f',
});
/** @type {Map<string, string>} */
const LIFESTYLE_FIELDS = new Map(
  Object.entries(LIFESTYLE_CODES).map(
    ([field, code]) => /** @type {[string, string]} */ ([code, field]),
  ),
);

/**
 * A compact form for Redis (about 20 bytes a card instead of 120).
 * @param {Array<Record<string, any>>} reasons
 * @returns {string}
 */
export function encodeReasons(reasons) {
  return JSON.stringify(
    reasons.flatMap((r) => {
      switch (r.kind) {
        case 'shared_interests':
          return [['si', ...r.interests]];
        case 'same_looking_for':
          return [['lf', r.value]];
        case 'shared_language':
          return [['sl', ...r.languages]];
        case 'same_course':
          return [['sc', r.course]];
        case 'shared_lifestyle':
          return [
            [
              'ls',
              r.fields
                // eslint-disable-next-line security/detect-object-injection -- fixed keys
                .map((/** @type {keyof typeof LIFESTYLE_CODES} */ f) => LIFESTYLE_CODES[f])
                .join(''),
            ],
          ];
        case 'same_college':
          return [['co']];
        case 'new_here':
          return [['nh']];
        case 'same_campus':
          return [['ca']];
        default:
          return [];
      }
    }),
  );
}

/**
 * Reads what `encodeReasons` wrote. Anything unreadable is dropped, never guessed.
 * @param {string | null | undefined} text
 * @returns {Array<Record<string, any>>}
 */
export function decodeReasons(text) {
  /** @type {unknown} */
  let parsed;
  try {
    parsed = text ? JSON.parse(text) : [];
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  /** @type {Array<Record<string, any>>} */
  const out = [];
  for (const item of parsed.slice(0, 2)) {
    if (!Array.isArray(item)) continue;
    const [code, ...rest] = item;
    if (code === 'si' && rest.length > 0)
      out.push({ kind: 'shared_interests', interests: rest.slice(0, 2) });
    else if (code === 'lf' && typeof rest[0] === 'string')
      out.push({ kind: 'same_looking_for', value: rest[0] });
    else if (code === 'sl' && rest.length > 0)
      out.push({ kind: 'shared_language', languages: rest.slice(0, 2) });
    else if (code === 'sc' && typeof rest[0] === 'number')
      out.push({ kind: 'same_course', course: rest[0] });
    else if (code === 'ls' && typeof rest[0] === 'string') {
      const fields = [...rest[0]].flatMap((c) => LIFESTYLE_FIELDS.get(c) ?? []);
      if (fields.length > 0) out.push({ kind: 'shared_lifestyle', fields });
    } else if (code === 'co') out.push({ kind: 'same_college' });
    else if (code === 'nh') out.push({ kind: 'new_here' });
    else if (code === 'ca') out.push({ kind: 'same_campus' });
  }
  return out;
}
