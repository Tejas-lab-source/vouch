// @ts-check

/**
 * The name key (ADR 0091). First name only, lower case, unaccented, aspirates and long vowels
 * folded, repeated letters collapsed, so "Sneha", "Snehaa", "Sneeha" and "Snea" meet. This is the
 * JavaScript twin of the SQL function `profiles.search_norm` (migration 20261221100100); a test
 * compares both on a corpus, so change them together.
 */
const FOLDS = Object.freeze(
  /** @type {const} */ ([
    ['kh', 'k'],
    ['gh', 'g'],
    ['ch', 'c'],
    ['jh', 'j'],
    ['th', 't'],
    ['dh', 'd'],
    ['bh', 'b'],
    ['ph', 'f'],
    ['sh', 's'],
    ['ee', 'i'],
    ['oo', 'u'],
    ['w', 'v'],
    ['ii', 'i'],
    ['uu', 'u'],
  ]),
);

const LETTER_FOLDS = new Map([
  ['ø', 'o'],
  ['Ø', 'O'],
  ['æ', 'ae'],
  ['Æ', 'AE'],
  ['œ', 'oe'],
  ['Œ', 'OE'],
  ['ß', 'ss'],
  ['đ', 'd'],
  ['Đ', 'D'],
  ['ł', 'l'],
  ['Ł', 'L'],
  ['ı', 'i'],
  ['İ', 'I'],
]);

/**
 * @param {string} input
 * @returns {string}  The key; '' when the text has no Latin letters.
 */
export function normaliseName(input) {
  // Letters that do not decompose, folded like the database's unaccent.
  const letters = input.replace(/[øØæÆœŒßđĐłŁıİ]/gu, (c) => LETTER_FOLDS.get(c) ?? c);
  const first =
    letters.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().split(' ')[0] ?? '';
  let key = first.replace(/[^a-z]/g, '');
  for (const [from, to] of FOLDS) key = key.replaceAll(from, to);
  return key.replace(/(.)\1+/g, '$1');
}

/** The letters a person typed (any script), for the "at least 3 letters" rule. @param {string} text */
export const letterCount = (text) => (text.match(/\p{L}/gu) ?? []).length;
