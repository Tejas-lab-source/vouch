// @ts-check

/**
 * Chat-scanning rules (Phase 15A, ADR 0034), versioned in code. A match never blocks or
 * changes the message: it sends the message and the 5 before it to the moderators
 * (`message.flagged.v1`). Each rule has an id and a version; moderators' confirm/dismiss
 * decisions give each version a precision in the admin console, so a noisy rule is changed
 * (a new version) instead of silently trusted.
 *
 * Patterns are short, anchored on word boundaries and free of nested quantifiers (no ReDoS),
 * and run on lower-cased text with spacing normalised.
 * @typedef {{ id: string, version: number, severity: 'review' | 'priority', test: (text: string) => boolean, description: string }} ScanRule
 */

/** Matches when every group has at least one word in the text. @param {readonly (readonly string[])[]} groups */
const allOf = (groups) => (/** @type {string} */ text) => {
  const words = new Set(text.split(/[^a-z0-9₹@.]+/).filter(Boolean));
  return groups.every((group) => group.some((w) => words.has(w) || text.includes(` ${w} `)));
};

const MONEY = [
  'money',
  'rs',
  '₹',
  'rupees',
  'upi',
  'paytm',
  'gpay',
  'phonepe',
  'payment',
  'transfer',
];
const ASK = ['send', 'pay', 'transfer', 'need', 'lend', 'give'];
const MEDIA = [
  'photo',
  'photos',
  'pic',
  'pics',
  'video',
  'videos',
  'nudes',
  'images',
  'screenshots',
];
const EXPOSE = ['leak', 'share', 'post', 'upload', 'send', 'viral', 'forward'];
const CONDITION = ['unless', 'otherwise', 'else', 'pay', 'or'];

/** A UPI id (name@bank handle), the most common payment ask in India. */
const UPI_ID = /\b[a-z0-9._-]{2,40}@(?:ok[a-z]{2,8}|ybl|ibl|axl|paytm|upi|apl|ptyes)\b/;
/** "I am 15", "15 years old", "class 10" (school), under 18. */
const MINOR_AGE =
  /\b(?:i am|i'm|im|age)\s(?:1[0-7]|[1-9])\b|\b(?:1[0-7])\s?(?:years?|yrs?|yo)\b|\bclass\s(?:[6-9]|1[0-2])(?:th)?\b/;
const THREAT =
  /\b(?:i will|i'll|ill|gonna|going to)\s(?:kill|hurt|beat|find|ruin|destroy)\s(?:you|u)\b/;

/** @type {readonly ScanRule[]} */
export const SCAN_RULES = Object.freeze([
  {
    id: 'money_request',
    version: 1,
    severity: 'review',
    description: 'Asks for money or shares a UPI id (romance scams).',
    test: (t) => UPI_ID.test(t) || allOf([ASK, MONEY])(t),
  },
  {
    id: 'sextortion',
    version: 1,
    severity: 'priority',
    description: 'Threatens to share photos or videos unless something is done.',
    test: (t) => allOf([EXPOSE, MEDIA, CONDITION])(t),
  },
  {
    id: 'minor_age',
    version: 1,
    severity: 'priority',
    description: 'Says they are under 18 (or in school).',
    test: (t) => MINOR_AGE.test(t),
  },
  {
    id: 'threat',
    version: 1,
    severity: 'priority',
    description: 'A threat of violence.',
    test: (t) => THREAT.test(t),
  },
]);

/** Lower-cases and collapses spacing (so "I'M   15" matches). @param {string} body */
export const normaliseForScan = (body) =>
  ` ${body.toLowerCase().replace(/\s+/g, ' ').trim()} `.slice(0, 4002);

/**
 * The rules a message matches.
 * @param {string} body
 * @returns {ScanRule[]}
 */
export function scanMessage(body) {
  const text = normaliseForScan(body);
  return SCAN_RULES.filter((rule) => rule.test(text));
}
