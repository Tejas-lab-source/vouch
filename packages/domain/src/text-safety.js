// @ts-check
// Shared text-safety rules (Phase 15B, ADR 0042). Moved unchanged from the chat module's domain
// (Phase 9 link rule, Phase 15A scanning rules, ADR 0034): chat re-exports them, so its
// behaviour, rule ids and versions (and their precision history) are the same. The feed
// profile below adds the club-post rules.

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

/**
 * Links in a message: URLs with a scheme, `www.` addresses and bare domains with a common
 * top-level domain. Plain regexes without nested quantifiers (no catastrophic backtracking).
 * @param {string} body
 */
export function countLinks(body) {
  const withScheme = body.match(/\bhttps?:\/\/[^\s]+/gi) ?? [];
  const rest = body.replace(/\bhttps?:\/\/[^\s]+/gi, ' ');
  const www = rest.match(/\bwww\.[^\s]+/gi) ?? [];
  const bare =
    rest
      .replace(/\bwww\.[^\s]+/gi, ' ')
      .match(
        /\b[a-z0-9-]{1,63}\.(?:com|in|net|org|io|me|co|app|link|ly|xyz|info|site|online)\b/gi,
      ) ?? [];
  return withScheme.length + www.length + bare.length;
}

/**
 * The link rule (owner decision, Phase 9): at most `maxPerMessage` links, and none at all in a
 * sender's first `freeAfter` messages of a conversation.
 * @param {{ links: number, senderPriorMessages: number }} facts
 * @param {{ maxPerMessage: number, freeAfter: number }} limits
 * @returns {string | null}  A readable reason to refuse, or null.
 */
export function linkRule({ links, senderPriorMessages }, { maxPerMessage, freeAfter }) {
  if (links === 0) return null;
  if (senderPriorMessages < freeAfter) {
    return `Links can be shared after your first ${freeAfter} messages in a conversation.`;
  }
  if (links > maxPerMessage) return `A message can contain at most ${maxPerMessage} links.`;
  return null;
}

// --- Phase 15B: the feed profile (club posts, events, club pages) ------------------------

/**
 * URL shorteners hide where a link goes, so feed posts may not use them. Extended by
 * `FEED_SHORTENER_HOSTS`. Hosts match exactly or as a parent domain.
 */
export const SHORTENER_HOSTS = Object.freeze([
  'bit.ly',
  'bitly.com',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'is.gd',
  'buff.ly',
  'cutt.ly',
  'rebrand.ly',
  'shorturl.at',
  'rb.gy',
  'tiny.cc',
  'lnkd.in',
  's.id',
  'v.gd',
  'shorte.st',
  'adf.ly',
  't.ly',
  'surl.li',
]);

/**
 * Terms that send a post to a moderator (never published automatically, never silently
 * edited). Versioned with the post rules; extended by `FEED_BLOCKED_TERMS`. Matched as whole
 * words on lower-cased text.
 */
export const FEED_BLOCKED_TERMS = Object.freeze({
  version: 1,
  terms: [
    // Alcohol, gambling and betting (club posting guidelines)
    'alcohol',
    'beer',
    'vodka',
    'whisky',
    'whiskey',
    'liquor',
    'daaru',
    'daru',
    'betting',
    'gambling',
    'casino',
    'satta',
    // Political campaigning
    'vote for',
    'election campaign',
    // Paid promotion and money schemes
    'paid promotion',
    'sponsored post',
    'crypto',
    'forex',
    'investment scheme',
    'double your money',
    'earn from home',
  ],
});

/** The feed's link limit (owner: at most 2 links). */
export const FEED_MAX_LINKS = 2;

/**
 * Every link in a text, as written (scheme links, `www.` and bare domains), for the feed rules.
 * @param {string} text
 * @returns {string[]}
 */
export function linksIn(text) {
  const withScheme = text.match(/\b[a-z][a-z0-9+.-]{0,15}:\/\/[^\s]+/gi) ?? [];
  const rest = text.replace(/\b[a-z][a-z0-9+.-]{0,15}:\/\/[^\s]+/gi, ' ');
  const www = rest.match(/\bwww\.[^\s]+/gi) ?? [];
  const bare =
    rest
      .replace(/\bwww\.[^\s]+/gi, ' ')
      .match(
        /\b[a-z0-9-]{1,63}\.(?:com|in|net|org|io|me|co|app|link|ly|xyz|info|site|online|gl|gd|at|li|cc|id)\b/gi,
      ) ?? [];
  return [...withScheme, ...www, ...bare].map((l) => l.replace(/[).,!?;:'"]+$/, ''));
}

/**
 * The host of a link, lower-cased, or null when it is not a valid URL.
 * @param {string} link
 */
export function hostOf(link) {
  try {
    return new URL(link).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** @param {string} host @param {readonly string[]} list */
const hostIn = (host, list) => list.some((h) => host === h || host.endsWith(`.${h}`));

/**
 * Checks one link for the feed: `https://` only, a real host, and no URL shortener (the
 * built-in list plus `shorteners`).
 * @param {string} link
 * @param {{ shorteners?: readonly string[] }} [options]
 * @returns {{ ok: true, url: string, host: string } | { ok: false, reason: 'not_https' | 'shortener' | 'invalid' }}
 */
export function checkFeedLink(link, { shorteners = [] } = {}) {
  if (!/^https:\/\//i.test(link)) return { ok: false, reason: 'not_https' };
  const host = hostOf(link);
  if (!host || !host.includes('.')) return { ok: false, reason: 'invalid' };
  if (hostIn(host, SHORTENER_HOSTS) || hostIn(host, shorteners)) {
    return { ok: false, reason: 'shortener' };
  }
  return { ok: true, url: link, host };
}

/**
 * The feed profile (Phase 15B, ADR 0042), for post text, event fields and club pages:
 * - links: at most 2, `https://` only, no shorteners; each is returned with its host, so
 *   clients show the domain. A link that breaks a rule refuses the text (`errors`).
 * - review: the chat scanning rules and the blocked-terms list. A match never blocks: the post
 *   goes to a moderator instead of publishing.
 * @param {string} text
 * @param {{ shorteners?: readonly string[], blockedTerms?: readonly string[] }} [options]
 * @returns {{ links: { url: string, host: string }[], errors: ('too_many_links' | 'not_https' | 'shortener' | 'invalid')[], review: { id: string, version: number }[] }}
 */
export function checkFeedText(text, options = {}) {
  const shorteners = options.shorteners ?? [];
  const terms = [...FEED_BLOCKED_TERMS.terms, ...(options.blockedTerms ?? [])].map((t) =>
    t.toLowerCase().trim(),
  );
  const found = linksIn(text);
  /** @type {('too_many_links' | 'not_https' | 'shortener' | 'invalid')[]} */
  const errors = [];
  /** @type {{ url: string, host: string }[]} */
  const links = [];
  if (found.length > FEED_MAX_LINKS) errors.push('too_many_links');
  for (const link of found) {
    const checked = checkFeedLink(link, { shorteners });
    if (checked.ok) links.push({ url: checked.url, host: checked.host });
    else if (!errors.includes(checked.reason)) errors.push(checked.reason);
  }
  const lower = ` ${text.toLowerCase().replace(/\s+/g, ' ')} `;
  const review = scanMessage(text).map((r) => ({ id: r.id, version: r.version }));
  const termHit = terms.find((t) => t.length > 0 && hasWord(lower, t));
  if (termHit) review.push({ id: 'blocked_term', version: FEED_BLOCKED_TERMS.version });
  return { links, errors, review };
}

const WORD = /[a-z0-9]/;

/**
 * Whether `term` appears in `text` as whole words (no letter or digit on either side), with a
 * plain search: no regular expression is built from configurable terms.
 * @param {string} text @param {string} term
 */
function hasWord(text, term) {
  for (let at = text.indexOf(term); at !== -1; at = text.indexOf(term, at + 1)) {
    const before = text.charAt(at - 1);
    const after = text.charAt(at + term.length);
    if (!WORD.test(before) && !WORD.test(after)) return true;
  }
  return false;
}

// --- Phase 16: the profile profile (bio and prompt answers, ADR 0050) --------------------

/** Characters that may sit between the digits of a written phone number. */
const PHONE_SEPARATORS = new Set([' ', '.', '-', '(', ')', '\t']);

/**
 * Whether the text contains a phone number: a run of 8 or more digits, with up to 3 spaces,
 * dots, dashes or brackets between them ("+91 98765 43210", "98-765.43.210"). A single linear
 * scan, so there is no backtracking to attack.
 * @param {string} text
 */
export function hasPhoneNumber(text) {
  let digits = 0;
  let gap = 0;
  for (const ch of text) {
    if (ch >= '0' && ch <= '9') {
      digits += 1;
      gap = 0;
      if (digits >= 8) return true;
    } else if (PHONE_SEPARATORS.has(ch) && digits > 0 && gap < 3) {
      gap += 1;
    } else {
      digits = 0;
      gap = 0;
    }
  }
  return false;
}

/**
 * The rules for the free text of a profile (bio, prompt answers).
 * - `errors`: `link` (any link, bare domain or e-mail address) or `phone`. The save is refused
 *   with a readable error: people share contact details in chat after matching.
 * - `review`: scan rules (threat, sextortion, minor age, money request) that matched. The text is
 *   STILL SAVED; the caller opens a safety review flag. Nothing is ever blocked silently.
 * @param {string} text
 * @returns {{ errors: ('link' | 'phone')[], review: { id: string, version: number, severity: 'review' | 'priority' }[] }}
 */
export function checkProfileText(text) {
  /** @type {('link' | 'phone')[]} */
  const errors = [];
  if (countLinks(text) > 0 || /\S@\S+\.\S/.test(text)) errors.push('link');
  if (hasPhoneNumber(text)) errors.push('phone');
  const review = scanMessage(text).map((r) => ({
    id: r.id,
    version: r.version,
    severity: r.severity,
  }));
  return { errors, review };
}
