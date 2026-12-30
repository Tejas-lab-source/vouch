// @ts-check

/**
 * Finds text that was never filled in (Phase 32): a bracketed placeholder such as
 * `[Grievance officer name]` or `[LEGAL_RETENTION_DAYS]`, or a reserved `.example` address such as
 * `grievance@vouch.example`. Public text must contain neither. Ordinary words ("for example") do
 * not count.
 */
const PATTERNS = Object.freeze([
  /\[[A-Za-z][A-Za-z0-9_ .,@'-]*\]/g,
  /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.example\b/g,
  /\bhttps?:\/\/(?:[\w-]+\.)*example(?:\.(?:com|org|net|app|edu))?\b/g,
  /\b[\w-]+(?:\.[\w-]+)*\.example\b/g,
]);

/**
 * Every unfilled placeholder in a text, in order, without duplicates.
 * @param {string} text
 * @returns {string[]}
 */
export function placeholdersIn(text) {
  const found = new Set();
  for (const pattern of PATTERNS) for (const match of text.matchAll(pattern)) found.add(match[0]);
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
