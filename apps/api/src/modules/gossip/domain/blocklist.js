// @ts-check
import { normaliseTerm, skeletonOf, tokensOf } from './normalise.js';

/**
 * Layer 1b of Gossip moderation, the versioned blocklist (ADR 0073). A term is matched on the
 * normalised text, so spacing, symbols, leetspeak, repeated letters and Devanagari do not hide
 * it. Short terms (under six letters once normalised) only match as whole words, so a word that
 * merely contains "kys" or "rape" inside another word does not trip it.
 *
 * @typedef {'threat' | 'sexual_violence' | 'self_harm' | 'hate' | 'harassment' | 'sexual' | 'drugs' | 'accusation' | 'misinformation' | 'name'} BlockCategory
 * @typedef {{ id: string, term: string, severity: 'block' | 'hold', category: BlockCategory, wholeWord: boolean }} BlockTerm
 * @typedef {{ category: BlockCategory, severity: 'block' | 'hold' }} BlockHit
 */

/** The order categories are reported in when several fire: the most serious first. */
export const CATEGORY_PRIORITY = /** @type {const} */ ([
  'threat',
  'self_harm',
  'sexual_violence',
  'hate',
  'harassment',
  'sexual',
  'drugs',
  'accusation',
  'misinformation',
  'name',
]);

/**
 * @param {readonly BlockTerm[]} terms
 * @returns {{ norm: string, phrase: string, whole: boolean, category: BlockCategory, severity: 'block' | 'hold' }[]}
 */
export function compileBlocklist(terms) {
  return terms
    .map((t) => {
      const norm = normaliseTerm(t.term);
      return {
        norm,
        phrase: ` ${tokensOf(t.term).join(' ')} `,
        whole: t.wholeWord || norm.length < 8,
        category: t.category,
        severity: t.severity,
      };
    })
    .filter((t) => t.norm.length > 0);
}

/**
 * @param {string} text
 * @param {ReturnType<typeof compileBlocklist>} compiled
 * @returns {BlockHit[]}
 */
export function matchBlocklist(text, compiled) {
  const skeleton = skeletonOf(text);
  const phrased = ` ${tokensOf(text).join(' ')} `;
  /** @type {Map<string, BlockHit>} */
  const hits = new Map();
  for (const term of compiled) {
    const found = term.whole ? phrased.includes(term.phrase) : skeleton.includes(term.norm);
    if (!found) continue;
    const key = `${term.category}:${term.severity}`;
    if (!hits.has(key)) hits.set(key, { category: term.category, severity: term.severity });
  }
  return [...hits.values()];
}

/**
 * The single worst hit: a block beats a hold, then the category order above.
 * @param {readonly BlockHit[]} hits @returns {BlockHit | null}
 */
export function worstHit(hits) {
  let best = /** @type {BlockHit | null} */ (null);
  const rank = (/** @type {BlockHit} */ h) =>
    (h.severity === 'block' ? 0 : 100) + CATEGORY_PRIORITY.indexOf(h.category);
  for (const hit of hits) if (!best || rank(hit) < rank(best)) best = hit;
  return best;
}
