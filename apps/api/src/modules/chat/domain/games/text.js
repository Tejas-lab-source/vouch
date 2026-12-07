// @ts-check
/* eslint-disable security/detect-object-injection, security/detect-unsafe-regex -- lookups use fixed tables and validated indexes; the patterns are fixed and linear */
import { GAME_LIMITS } from './catalog.js';

/**
 * Folds an answer for comparison: case, accents, spacing, punctuation and a leading "the" never
 * matter ("The  Lion King!" equals "lion king").
 * @param {string} text
 */
export function foldAnswer(text) {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(the|a|an)\s+/, '')
    .replace(/\s+/g, '');
}

/**
 * Whether a guess is the answer: equal after folding, or one edit apart for answers of 6 or
 * more characters (a typo should not cost the round).
 * @param {string} guess @param {string} answer
 */
export function sameAnswer(guess, answer) {
  const a = foldAnswer(guess);
  const b = foldAnswer(answer);
  if (a.length === 0 || b.length === 0) return false;
  if (a === b) return true;
  if (b.length < 6 || Math.abs(a.length - b.length) > 1) return false;
  return editDistanceAtMostOne(a, b);
}

/** @param {string} a @param {string} b */
function editDistanceAtMostOne(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  const [longer, shorter] = a.length > b.length ? [a, b] : [b, a];
  return longer.slice(i + 1) === shorter.slice(i);
}

const EMOJI_ONLY =
  /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200D|\uFE0F|[\u{1F1E6}-\u{1F1FF}\u{E0020}-\u{E007F}])+$/u;

/**
 * An emoji clue: only emoji (spaces between them are fine), 1 to 12 of them. Letters, digits
 * and punctuation are refused, so a clue cannot smuggle in words.
 * @param {string} clue
 * @returns {string | null}  The clue without spaces, or null when it is not valid.
 */
export function parseEmojiClue(clue) {
  const compact = clue.replace(/\s+/g, '');
  if (!EMOJI_ONLY.test(compact)) return null;
  const count = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(compact)].length;
  return count >= 1 && count <= GAME_LIMITS.clueMaxEmoji ? compact : null;
}

/** A small stable hash (FNV-1a) used to draw prompts the same way for the same game and round. @param {string} text */
export function hash32(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
