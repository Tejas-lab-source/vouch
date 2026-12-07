// @ts-check
/* eslint-disable security/detect-unsafe-regex, security/detect-non-literal-regexp -- the patterns are fixed and linear; a college roll pattern is staff-set and compiled once */
import { AMBIGUOUS_NAMES, COMMON_FIRST_NAMES } from './first-names.js';
import { collapseRepeats, foldText, joinDotted, mapLeet, tokensOf } from './normalise.js';

/**
 * Layer 1 of Gossip moderation, the identity filter (ADR 0074). Pure: text and data in, issues
 * out. It names the rule that fired, never the word. `block` stops the post; `hold` sends it to
 * a person.
 *
 * @typedef {'name' | 'phone' | 'email' | 'handle' | 'link' | 'roll' | 'room'} IdentityRule
 * @typedef {{ rule: IdentityRule, severity: 'block' | 'hold' }} IdentityIssue
 * @typedef {{ exact: Set<string>, long: Set<string>, deleted: Set<string>, sameLength: Set<string> }} NameIndex
 */

const DIGIT_WORDS = new Set(
  [
    'zero',
    'one',
    'two',
    'three',
    'four',
    'five',
    'six',
    'seven',
    'eight',
    'nine',
    'shunya',
    'ek',
    'do',
    'teen',
    'char',
    'paanch',
    'panch',
    'chhe',
    'che',
    'saat',
    'sat',
    'aath',
    'ath',
    'nau',
  ].flatMap((w) => [w, collapseRepeats(w)]),
);

/** Words that are never treated as a person's name even when a profile uses them. */
const NAME_STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'you',
  'not',
  'but',
  'all',
  'are',
  'sir',
  'bro',
  'dear',
  'mr',
  'mrs',
  'miss',
  'dr',
  'prof',
  'new',
  'old',
  'one',
  'hey',
  'was',
  'has',
]);

const HONORIFICS = new Set(['mr', 'mrs', 'ms', 'mister', 'dr', 'prof', 'professor']);
/** Words that follow a title without naming anyone ("Dr. is late"). */
const TITLE_FOLLOWERS = new Set([
  'the',
  'and',
  'was',
  'has',
  'had',
  'who',
  'said',
  'will',
  'from',
  'for',
  'not',
  'but',
  'are',
  'ne',
  'ka',
  'ki',
  'ke',
  'se',
  'ko',
  'hai',
  'tha',
  'nahi',
  'bhi',
  'jo',
  'wala',
  'wale',
  'bahut',
]);

/** Everyday Hinglish words that collide with common first names once letters are collapsed. */
const FUNCTION_WORDS = new Set([
  'mera',
  'mere',
  'meri',
  'bhai',
  'bhaiya',
  'bhaiyya',
  'didi',
  'band',
  'bandh',
  'sab',
  'sabse',
  'kya',
  'kaun',
  'kab',
  'kal',
  'aaj',
  'tera',
  'teri',
  'tere',
  'uska',
  'uski',
  'uske',
  'humara',
]);

/** @param {string} word */
function deletesOf(word) {
  /** @type {string[]} */
  const out = [];
  for (let i = 0; i < word.length; i += 1) out.push(word.slice(0, i) + word.slice(i + 1));
  return out;
}

/**
 * An index of names for exact and edit-distance-1 lookups. Distance one is one letter more, one
 * letter fewer, or one letter different (symmetric delete, checked precisely so that two
 * deletions never count as one edit).
 * @param {Iterable<string>} words  Already tokenised and collapsed.
 * @returns {NameIndex}
 */
export function buildNameIndex(words) {
  const exact = new Set();
  const long = new Set();
  const deleted = new Set();
  const sameLength = new Set();
  for (const word of words) {
    if (word.length < 3 || NAME_STOPWORDS.has(word)) continue;
    exact.add(word);
    if (word.length >= 5 && word.length <= 14) {
      long.add(word);
      for (const [i, d] of deletesOf(word).entries()) {
        deleted.add(d);
        // A substitution at position i leaves the same word once position i is removed.
        sameLength.add(`${i}:${d}`);
      }
    }
  }
  return { exact, long, deleted, sameLength };
}

/**
 * Splits full names ("Rahul Sharma") into the words an index holds.
 * @param {Iterable<string>} names @returns {string[]}
 */
export function nameWords(names) {
  /** @type {string[]} */
  const out = [];
  for (const name of names) out.push(...tokensOf(name));
  return out;
}

/**
 * A word within one edit of a name (one letter more, fewer or different; not the name itself).
 * @param {NameIndex} index @param {string} token @param {number} [minLength]
 */
function fuzzyIn(index, token, minLength = 5) {
  if (token.length < minLength || token.length > 14) return false;
  if (index.deleted.has(token)) return true;
  return deletesOf(token).some(
    (d, i) => index.long.has(d) || (index.sameLength.has(`${i}:${d}`) && !index.exact.has(token)),
  );
}

const COMMON_INDEX = buildNameIndex(COMMON_FIRST_NAMES);

/**
 * Phone numbers in any spacing, with or without +91, Devanagari digits included, and spelled-out
 * digit runs. Runs on the folded text, not on the leetspeak form.
 * @param {string} folded @param {string[]} tokens
 */
function hasPhone(folded, tokens) {
  // Ten digits in any spacing, or eight in a row (a date such as 12/12/2026 is neither).
  if (/\d{8,}/.test(folded)) return true;
  const grouped = folded.match(/(?:\d[\s\-.()/_,]*){10,}/g) ?? [];
  if (grouped.some((g) => (g.match(/\d/g) ?? []).length >= 10)) return true;
  let run = 0;
  for (const token of tokens) {
    run = DIGIT_WORDS.has(token) ? run + 1 : 0;
    if (run >= 7) return true;
  }
  return false;
}

const TLDS =
  'com|in|org|net|io|co|me|ly|app|xyz|edu|ac|gov|info|biz|tv|gg|link|page|site|online|store|shop|dev|ai|us|uk';
const EMAIL = new RegExp(
  '[a-z0-9][a-z0-9._%+-]*\\s*(?:@|\\(\\s*at\\s*\\)|\\[\\s*at\\s*\\]|\\{\\s*at\\s*\\})\\s*[a-z0-9-]+(?:\\s*(?:\\.|\\(\\s*dot\\s*\\)|\\[\\s*dot\\s*\\]|\\sdot\\s)\\s*[a-z0-9-]+)+' +
    '|[a-z0-9][a-z0-9._%+-]*\\sat\\s[a-z0-9-]+\\s*(?:\\.|\\sdot\\s)\\s*(?:' +
    TLDS +
    ')\\b',
);
const HANDLE = /(?:^|[^a-z0-9._%+-])@[a-z0-9_.]{2,30}/;
const PLATFORM_ID =
  /\b(?:insta(?:gram)?|snap(?:chat)?|telegram|tg)\b\s*(?:id|handle|username|user|name|account|acc|dm|:|-|=|@)/;
const PLATFORM_IS =
  /\b(?:insta(?:gram)?|snap(?:chat)?|telegram|tg)\b\s*(?:is|at|pe|-|:|=)?\s*@?[a-z0-9._]*[0-9_.][a-z0-9._]*/;
const PLATFORM_ANY = /\b(?:insta(?:gram)?|snapchat|telegram|whatsapp)\b/;
const LINK = new RegExp(
  `(?:\\bt\\.me\\b|\\bwa\\.me\\b|https?:\\/\\/|www\\s*\\.|\\b[a-z0-9-]{2,}\\s*(?:\\.|\\(\\s*dot\\s*\\)|\\sdot\\s)\\s*(?:${TLDS})\\b)`,
);
const ROLL_DEFAULT =
  /\b\d{2,4}[a-z]{2,6}\d{2,8}\b|\b(?:roll|enrol(?:l)?ment|reg(?:istration)?)\s*(?:no|number|num|#)?\s*[:\-=]?\s*[a-z0-9]{5,}\b/;
const ROOM =
  /\b(?:room|rm|hostel|block|bh|gh)\b\s*(?:no\.?|number|#)?\s*-?\s*\d{1,4}\b|\b[a-z]{1,2}\s?-?\s?\d{3}\b/;
const DESCRIPTOR =
  /\b(?:cse|cs|ece|eee|mech|mechanical|civil|it|ai|ml|ds|bba|mba|bcom|bsc|msc|mbbs|bca|mca|btech|mtech|ca|1st|2nd|3rd|4th|fy|sy|ty|first|second|third|final|fourth|year|yr|batch|sem|semester|section)\b/;

/**
 * Compiles a per-college roll pattern; a bad pattern is ignored (the default still applies).
 * @param {string | null | undefined} source
 * @returns {RegExp | null}
 */
export function compileRoll(source) {
  if (!source) return null;
  try {
    return new RegExp(source, 'i');
  } catch {
    return null;
  }
}

/**
 * The text as a person might disguise it: as typed, with spaced-out letters closed up, with
 * doubled letters collapsed, and with leetspeak mapped. Every pattern runs on every view.
 * @param {string} folded @returns {string[]}
 */
function viewsOf(folded) {
  const closed = folded.replace(
    /(?<![a-z0-9@_:.])[a-z0-9@_:.](?: [a-z0-9@_:.])+(?![a-z0-9@_:.])/g,
    (m) => m.replace(/ /g, ''),
  );
  const collapsed = closed.replace(/([a-z])\1+/g, '$1');
  return [...new Set([folded, closed, collapsed, mapLeet(collapsed)])];
}

/**
 * @param {string} text  The post text, as typed.
 * @param {{ names: NameIndex, roll?: RegExp | null }} data
 * @returns {IdentityIssue[]}
 */
export function checkIdentity(text, data) {
  const folded = joinDotted(foldText(text));
  const tokens = tokensOf(text);
  /** @type {IdentityIssue[]} */
  const issues = [];
  /** @param {IdentityRule} rule @param {'block' | 'hold'} severity */
  const add = (rule, severity) => {
    if (!issues.some((i) => i.rule === rule && i.severity === severity))
      issues.push({ rule, severity });
  };

  if (hasPhone(folded, tokens)) add('phone', 'block');
  for (const view of viewsOf(folded)) {
    const emailAt = view.match(EMAIL);
    if (emailAt) add('email', 'block');
    const withoutEmails = emailAt ? view.replace(EMAIL, ' ') : view;
    if (HANDLE.test(withoutEmails)) add('handle', 'block');
    if (PLATFORM_ID.test(view) || PLATFORM_IS.test(view)) add('handle', 'block');
    else if (PLATFORM_ANY.test(view)) add('handle', 'hold');
    if (LINK.test(withoutEmails)) add('link', 'block');
    if (ROLL_DEFAULT.test(view) || (data.roll && data.roll.test(view))) add('roll', 'block');
    if (ROOM.test(view) && DESCRIPTOR.test(view)) add('room', 'hold');
  }

  // "Mr. Sharma", "Dr Rao": a title and a word names a person even when we do not know them.
  for (const [i, token] of tokens.entries()) {
    const next = tokens[i + 1];
    if (HONORIFICS.has(token) && next && next.length >= 3 && !TITLE_FOLLOWERS.has(next)) {
      add('name', 'hold');
    }
  }

  for (const token of tokens) {
    if (token.length < 3) continue;
    // A real student at this college: exact or one edit away always blocks.
    if (data.names.exact.has(token) || fuzzyIn(data.names, token)) {
      add('name', 'block');
      continue;
    }
    // The common-names list: unambiguous long words block, short or ambiguous ones are looked at.
    if (FUNCTION_WORDS.has(token)) continue;
    if (COMMON_INDEX.exact.has(token)) {
      add('name', token.length >= 4 && !AMBIGUOUS_NAMES.has(token) ? 'block' : 'hold');
    } else if (fuzzyIn(COMMON_INDEX, token, 6)) {
      add('name', 'hold');
    }
  }
  return issues;
}
