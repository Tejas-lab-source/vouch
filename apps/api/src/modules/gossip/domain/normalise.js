// @ts-check
/* eslint-disable security/detect-object-injection, security/detect-unsafe-regex -- lookups use fixed tables and indexes; the patterns are linear */

/**
 * Text normalisation for the Gossip filters (ADR 0074). The original text is never changed or
 * stored in this form; these functions only produce what the matchers compare.
 *
 * Steps: Unicode compatibility fold and lower-case; remove zero-width characters; romanise
 * Devanagari (a small table: enough for Hindi words and names, not a full transliteration);
 * map leetspeak (zero to o, one to i, three to e, four to a, at-sign to a, dollar to s, five to s, seven to t); then either split into words
 * (`tokensOf`) or strip everything between letters (`skeletonOf`). Repeated letters collapse
 * ("raaahul" → "rahul") in both.
 */

const ZERO_WIDTH = /[\u200B-\u200F\u2060\uFEFF\u00AD]/g;

/** Devanagari digits to ASCII (phone numbers are often typed this way). */
const DEVANAGARI_DIGITS = '०१२३४५६७८९';

const INDEPENDENT_VOWELS = /** @type {Record<string, string>} */ ({
  अ: 'a',
  आ: 'a',
  इ: 'i',
  ई: 'i',
  उ: 'u',
  ऊ: 'u',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
  ऑ: 'o',
  ऍ: 'e',
});

const MATRAS = /** @type {Record<string, string>} */ ({
  'ा': 'a',
  'ि': 'i',
  'ी': 'i',
  'ु': 'u',
  'ू': 'u',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ॉ': 'o',
  'ॅ': 'e',
});

const CONSONANTS = /** @type {Record<string, string>} */ ({
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'n',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'n',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'f',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
  क़: 'q',
  ख़: 'kh',
  ग़: 'g',
  ज़: 'z',
  ड़: 'r',
  ढ़: 'rh',
  फ़: 'f',
  ळ: 'l',
});

const VIRAMA = '्';
const NASAL = new Set(['ं', 'ँ']);
const VISARGA = 'ः';
const NUKTA = '़';

/**
 * Romanises Devanagari runs and leaves everything else alone. A consonant carries an inherent
 * "a" that a matra replaces, a virama removes, and that is dropped at the end of a word (so
 * "मार" is "mar" and not "mara").
 * @param {string} text
 */
export function romaniseDevanagari(text) {
  if (!/[ऀ-ॿ]/.test(text)) return text;
  let out = '';
  const chars = [...text];
  for (let i = 0; i < chars.length; i += 1) {
    const ch = /** @type {string} */ (chars[i]);
    if (ch >= '०' && ch <= '९') {
      out += String(DEVANAGARI_DIGITS.indexOf(ch));
    } else if (Object.hasOwn(INDEPENDENT_VOWELS, ch)) {
      out += INDEPENDENT_VOWELS[ch];
    } else if (Object.hasOwn(CONSONANTS, ch)) {
      const base = /** @type {string} */ (CONSONANTS[ch]);
      // A following nukta only refines the consonant; the base letter is close enough.
      let j = i + 1;
      if (chars[j] === NUKTA) j += 1;
      const after = chars[j];
      if (after === VIRAMA) {
        out += base;
        i = j;
      } else if (after !== undefined && Object.hasOwn(MATRAS, after)) {
        out += base + MATRAS[after];
        i = j;
      } else {
        // The inherent "a": dropped where the word ends (so "मार" is "maar", not "maara").
        const continues =
          after !== undefined &&
          (Object.hasOwn(CONSONANTS, after) ||
            Object.hasOwn(INDEPENDENT_VOWELS, after) ||
            NASAL.has(after) ||
            after === VISARGA);
        out += continues ? `${base}a` : base;
        i = j - 1;
      }
    } else if (NASAL.has(ch)) {
      out += 'n';
    } else if (ch === VISARGA) {
      out += 'h';
    } else if (ch === NUKTA || ch === VIRAMA || Object.hasOwn(MATRAS, ch)) {
      // A stray sign without a base: ignored.
    } else if (ch === '।' || ch === '॥') {
      out += ' ';
    } else {
      out += ch;
    }
  }
  return out;
}

/** Leetspeak and look-alike symbols to the letter they stand for. */
const LEET = /** @type {Record<string, string>} */ ({
  0: 'o',
  1: 'i',
  3: 'e',
  4: 'a',
  '@': 'a',
  $: 's',
  5: 's',
  7: 't',
  '!': 'i',
  '|': 'i',
  '€': 'e',
  '£': 'l',
});

/**
 * The first step for every matcher: fold, lower-case, drop invisible characters, romanise.
 * @param {string} text
 */
export function foldText(text) {
  return romaniseDevanagari(String(text).normalize('NFKC').replace(ZERO_WIDTH, '').toLowerCase())
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

/** @param {string} text */
export const mapLeet = (text) =>
  text
    .replace(/!+(?=[a-z])/g, 'i')
    .replace(/[01345 7@$|€£]/g, (c) => (c === ' ' ? ' ' : (LEET[c] ?? c)));

/** Collapses runs of the same letter ("raaahul" to "rahul"). @param {string} text */
export const collapseRepeats = (text) => text.replace(/([a-z])\1+/g, '$1');

/**
 * "w.i.l.l" and "r-a-p-e" are one word each: letters or digits joined by dots, dashes,
 * underscores or stars are closed up before matching, so a sentence written this way keeps its
 * word gaps.
 * @param {string} text @returns {string}
 */
export function joinDotted(text) {
  return text.replace(/(?<![a-z0-9])[a-z0-9](?:[.\-_*]+[a-z0-9])+(?![a-z0-9])/g, (m) =>
    m.replace(/[.\-_*]+/g, ''),
  );
}

/**
 * Words, as a matcher sees them: folded, leetspeak mapped, split on anything that is not a
 * letter, repeated letters collapsed, and runs of single letters ("r a h u l", "r.a.h.u.l")
 * joined into one word.
 * @param {string} text @returns {string[]}
 */
export function tokensOf(text) {
  const folded = mapLeet(joinDotted(foldText(text)));
  // Letters spread out with single spaces ("r a h u l") form one word, and two or more spaces
  // in a row are the gap between words: "r a h u l  i s  h e r e" is three words, not one.
  const chunks = folded.split(/\s{2,}/);
  /** @type {string[]} */
  const out = [];
  for (const chunk of chunks) {
    const raw = chunk.split(/[^a-z]+/).filter(Boolean);
    let run = '';
    const flush = () => {
      if (run.length > 0) out.push(run);
      run = '';
    };
    for (const word of raw) {
      if (word.length === 1) {
        run += word;
      } else {
        flush();
        out.push(word);
      }
    }
    flush();
  }
  return out.map(collapseRepeats);
}

/**
 * Only the letters, joined: catches words broken up by symbols or spaces ("m a a r d u n g a").
 * @param {string} text @returns {string}
 */
export function skeletonOf(text) {
  return collapseRepeats(mapLeet(foldText(text)).replace(/[^a-z]+/g, ''));
}

/**
 * The same, for a stored term: spaces and symbols never matter.
 * @param {string} term
 */
export const normaliseTerm = (term) => skeletonOf(term);

/**
 * Digits only, with Devanagari and full-width digits folded; for phone-number checks, which run
 * on the digits and not on the leetspeak form.
 * @param {string} text
 */
export function digitsOf(text) {
  return foldText(text).replace(/[^0-9]/g, '');
}

/** @param {string} text */
export function foldDigits(text) {
  return foldText(text);
}
