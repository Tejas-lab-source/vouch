// @ts-check
/* eslint-disable security/detect-object-injection -- lookups use fixed tables and validated indexes */
import { DARES_CHILL, DARES_FLIRTY, TRUTHS_CHILL, TRUTHS_FLIRTY } from './tod.js';
import { TOT_CHILL, TOT_FLIRTY, WYR_CHILL, WYR_FLIRTY } from './pairs.js';
import { GUESS_CHILL, GUESS_FLIRTY, QUIZ_CHILL, QUIZ_FLIRTY } from './quiz.js';
import { NHIE_CHILL, NHIE_FLIRTY } from './nhie.js';
import {
  CAMPUS_GUESS,
  CAMPUS_NHIE,
  CAMPUS_QUIZ,
  CAMPUS_TOT,
  CAMPUS_TRUTH,
  CAMPUS_WYR,
} from './campus.js';

/**
 * @typedef {{ seedKey: string, game: string, kind: string, intensity: 'chill' | 'flirty', deck: 'general' | 'campus', lang: 'en' | 'hinglish' | 'hi', text: string, options: string[] | null }} SeedPrompt
 */

const LANG_ORDER = /** @type {const} */ (['en', 'hinglish', 'hi']);

/** @param {string} block @returns {string[][]} one `[en, hinglish, hi]` per line */
const lines = (block) =>
  block
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.split('##').map((p) => p.trim()));

/**
 * @param {string} block @param {{ game: string, kind: string, intensity: 'chill' | 'flirty', deck: 'general' | 'campus', shape: 'text' | 'pair' | 'quiz' }} d
 * @returns {SeedPrompt[]}
 */
function expand(block, d) {
  /** @type {SeedPrompt[]} */
  const out = [];
  lines(block).forEach((parts, i) => {
    if (parts.length !== 3)
      throw new Error(
        `seed ${d.game}/${d.kind}/${d.deck}/${d.intensity} line ${i + 1}: expected 3 languages, got ${parts.length}`,
      );
    LANG_ORDER.forEach((lang, li) => {
      const raw = /** @type {string} */ (parts[li]);
      const seedKey = `${d.game}:${d.deck}:${d.intensity}:${d.kind}:${String(i + 1).padStart(3, '0')}:${lang}`;
      const base = {
        seedKey,
        game: d.game,
        kind: d.kind,
        intensity: d.intensity,
        deck: d.deck,
        lang,
      };
      if (d.shape === 'text') out.push({ ...base, text: raw, options: null });
      else {
        const bits = raw.split(' / ').map((s) => s.trim());
        if (d.shape === 'pair') {
          if (bits.length !== 2) throw new Error(`seed ${seedKey}: a pair needs exactly 2 options`);
          out.push({ ...base, text: bits.join(' / '), options: bits });
        } else {
          if (bits.length < 3)
            throw new Error(`seed ${seedKey}: a quiz needs a question and 2+ options`);
          out.push({ ...base, text: /** @type {string} */ (bits[0]), options: bits.slice(1) });
        }
      }
    });
  });
  return out;
}

/** @type {Array<[string, Parameters<typeof expand>[1]]>} */
const SOURCES = [
  [
    TRUTHS_CHILL,
    { game: 'truth_or_dare', kind: 'truth', intensity: 'chill', deck: 'general', shape: 'text' },
  ],
  [
    DARES_CHILL,
    { game: 'truth_or_dare', kind: 'dare', intensity: 'chill', deck: 'general', shape: 'text' },
  ],
  [
    TRUTHS_FLIRTY,
    { game: 'truth_or_dare', kind: 'truth', intensity: 'flirty', deck: 'general', shape: 'text' },
  ],
  [
    DARES_FLIRTY,
    { game: 'truth_or_dare', kind: 'dare', intensity: 'flirty', deck: 'general', shape: 'text' },
  ],
  [
    WYR_CHILL,
    { game: 'would_you_rather', kind: 'pair', intensity: 'chill', deck: 'general', shape: 'pair' },
  ],
  [
    WYR_FLIRTY,
    { game: 'would_you_rather', kind: 'pair', intensity: 'flirty', deck: 'general', shape: 'pair' },
  ],
  [
    TOT_CHILL,
    { game: 'this_or_that', kind: 'pair', intensity: 'chill', deck: 'general', shape: 'pair' },
  ],
  [
    TOT_FLIRTY,
    { game: 'this_or_that', kind: 'pair', intensity: 'flirty', deck: 'general', shape: 'pair' },
  ],
  [
    QUIZ_CHILL,
    { game: 'compat_quiz', kind: 'quiz', intensity: 'chill', deck: 'general', shape: 'quiz' },
  ],
  [
    QUIZ_FLIRTY,
    { game: 'compat_quiz', kind: 'quiz', intensity: 'flirty', deck: 'general', shape: 'quiz' },
  ],
  [
    GUESS_CHILL,
    { game: 'guess_my_answer', kind: 'quiz', intensity: 'chill', deck: 'general', shape: 'quiz' },
  ],
  [
    GUESS_FLIRTY,
    { game: 'guess_my_answer', kind: 'quiz', intensity: 'flirty', deck: 'general', shape: 'quiz' },
  ],
  [
    NHIE_CHILL,
    {
      game: 'never_have_i_ever',
      kind: 'statement',
      intensity: 'chill',
      deck: 'general',
      shape: 'text',
    },
  ],
  [
    NHIE_FLIRTY,
    {
      game: 'never_have_i_ever',
      kind: 'statement',
      intensity: 'flirty',
      deck: 'general',
      shape: 'text',
    },
  ],
  [
    CAMPUS_TRUTH,
    { game: 'truth_or_dare', kind: 'truth', intensity: 'chill', deck: 'campus', shape: 'text' },
  ],
  [
    CAMPUS_WYR,
    { game: 'would_you_rather', kind: 'pair', intensity: 'chill', deck: 'campus', shape: 'pair' },
  ],
  [
    CAMPUS_TOT,
    { game: 'this_or_that', kind: 'pair', intensity: 'chill', deck: 'campus', shape: 'pair' },
  ],
  [
    CAMPUS_QUIZ,
    { game: 'compat_quiz', kind: 'quiz', intensity: 'chill', deck: 'campus', shape: 'quiz' },
  ],
  [
    CAMPUS_NHIE,
    {
      game: 'never_have_i_ever',
      kind: 'statement',
      intensity: 'chill',
      deck: 'campus',
      shape: 'text',
    },
  ],
  [
    CAMPUS_GUESS,
    { game: 'guess_my_answer', kind: 'quiz', intensity: 'chill', deck: 'campus', shape: 'quiz' },
  ],
];

/** Every curated seed prompt, all languages, with a stable `seedKey`. @returns {SeedPrompt[]} */
export const buildSeedPrompts = () => SOURCES.flatMap(([block, d]) => expand(block, d));
