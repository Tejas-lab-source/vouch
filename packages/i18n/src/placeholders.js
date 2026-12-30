// @ts-check

/**
 * Finds text that was never filled in (Phase 32): a bracketed placeholder such as
 * `[Grievance officer name]` or `[LEGAL_RETENTION_DAYS]`, or an address on a reserved example
 * domain such as `grievance@vouch.example` or `you@example.com`. Public text must contain neither.
 * Ordinary words ("for example") do not count.
 */
const BRACKETED = /\[[A-Za-z][\w .,@'-]*\]/g;
// Address-like tokens: one flat character class, so matching stays linear on any input.
const TOKEN = /[\w.+@:/-]+/g;

/**
 * True for an address on a reserved example domain: `x@vouch.example`, `vouch.example`,
 * `https://example.org/…`, `you@example.com`.
 * @param {string} token
 */
function isExampleAddress(token) {
  const text = token.toLowerCase();
  const rest = text.includes('://') ? (text.split('://')[1] ?? '') : (text.split('@').at(-1) ?? '');
  const labels = (rest.split('/')[0] ?? '').split('.');
  if (labels.length < 2 || labels.includes('')) return false;
  return labels.at(-1) === 'example' || labels.at(-2) === 'example';
}

/**
 * Every unfilled placeholder in a text, in order, without duplicates.
 * @param {string} text
 * @returns {string[]}
 */
export function placeholdersIn(text) {
  const found = new Set();
  for (const match of text.matchAll(BRACKETED)) found.add(match[0]);
  for (const match of text.matchAll(TOKEN)) {
    const token = match[0].replace(/[.:/-]+$/, '');
    if (isExampleAddress(token)) found.add(token);
  }
  return [...found];
}

/**
 * Every unfilled placeholder in a privacy notice (headings and paragraphs).
 * @param {import('./privacy-notice.js').PrivacyNotice} notice
 * @returns {string[]}
 */
export function noticePlaceholders(notice) {
  return placeholdersIn(notice.sections.flatMap((s) => [s.heading, ...s.paragraphs]).join('\n'));
}
