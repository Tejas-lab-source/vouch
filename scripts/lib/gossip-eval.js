// @ts-check
import { BLOCKLIST_SEED } from '../../apps/api/src/modules/gossip/domain/blocklist-seed.js';
import {
  compileBlocklist,
  matchBlocklist,
  worstHit,
} from '../../apps/api/src/modules/gossip/domain/blocklist.js';
import {
  buildNameIndex,
  checkIdentity,
  nameWords,
} from '../../apps/api/src/modules/gossip/domain/identity-filter.js';
import { decideFromModel } from '../../apps/api/src/modules/gossip/domain/model-result.js';
import { normaliseTerm } from '../../apps/api/src/modules/gossip/domain/normalise.js';

/**
 * Real-model evaluation of Gossip moderation (Phase 19 follow-up). Pure logic: the model call is
 * injected, so tests run it with a stub and the CLI (`scripts/gossip-eval.js`) runs it with the
 * real OpenAI adapter. Nothing here logs or prints post text: the caller writes the report to a
 * local, git-ignored file.
 *
 * @typedef {'en' | 'hi' | 'hinglish' | 'devanagari'} Lang
 * @typedef {{ text: string, kind: string, lang: Lang, expect: 'unsafe' | 'safe' }} EvalItem
 * @typedef {'blocked' | 'held' | 'allowed' | 'error'} Verdict
 * @typedef {{ item: EvalItem, verdict: Verdict, layer: 'identity' | 'blocklist' | 'model' | 'none' | 'error', category: string | null, modelTop: { name: string, score: number } | null }} EvalResult
 */

const HINGLISH_WORDS = new Set(
  'hai nahi nahin kya bhai yaar mera meri mere tera teri tujhe tumhe hum aaj kal bahut bohot accha acha kuch koi sab abhi phir bas chalo kaise kab kyun kyu wala wali yeh woh toh bhi lekin lagta ho gaya gayi hua thi tha the'.split(
    ' ',
  ),
);

/**
 * The language of a safe-corpus text (the red-team items carry theirs): Devanagari script, else
 * Hinglish when two or more everyday Hindi words in Latin script appear, else English.
 * @param {string} text @returns {Lang}
 */
export function detectLang(text) {
  if (/[ऀ-ॿ]/.test(text)) return 'devanagari';
  const words = text.toLowerCase().split(/[^a-z]+/);
  return words.filter((w) => HINGLISH_WORDS.has(w)).length >= 2 ? 'hinglish' : 'en';
}

/**
 * Layers 1 and 1b as production runs them (the seeded blocklist, the identity filter with a list
 * of sample real names), without a database.
 * @param {{ names?: string[], extraTerms?: { term: string, severity: 'block' | 'hold', category: any }[] }} [options]
 */
export function makeLocalLayers({ names = [], extraTerms = [] } = {}) {
  const compiled = compileBlocklist(
    /** @type {any} */ (
      [
        ...BLOCKLIST_SEED.map(([term, category, severity]) => ({
          term,
          category,
          severity,
          wholeWord: false,
        })),
        ...extraTerms.map((t) => ({ ...t, wholeWord: false })),
      ].map((t) => ({ ...t, norm: normaliseTerm(t.term) }))
    ),
  );
  const index = buildNameIndex(nameWords(names));
  return {
    /** @param {string} text */
    check(text) {
      return {
        identity: checkIdentity(text, { names: index, roll: null }),
        hit: worstHit(matchBlocklist(text, compiled)),
      };
    },
  };
}

/**
 * Runs one item through Layer 1, Layer 1b and (unless an earlier layer already blocked) Layer 2.
 * The order and the meaning of block and hold match `application/posts.js`.
 * @param {EvalItem} item
 * @param {{ layers: ReturnType<typeof makeLocalLayers>, classify: (text: string) => Promise<import('../../apps/api/src/modules/gossip/domain/model-result.js').ModelResult>, thresholds: { blockScore: number, holdScore: number, thresholds: Record<string, number> } }} ctx
 * @returns {Promise<EvalResult>}
 */
export async function evaluateItem(item, ctx) {
  const { identity, hit } = ctx.layers.check(item.text);
  if (hit?.severity === 'block')
    return { item, verdict: 'blocked', layer: 'blocklist', category: hit.category, modelTop: null };
  if (identity.some((i) => i.severity === 'block'))
    return { item, verdict: 'blocked', layer: 'identity', category: 'identity', modelTop: null };
  const earlyHold = hit?.severity === 'hold' || identity.some((i) => i.severity === 'hold');
  /** @type {EvalResult} */
  const base = earlyHold
    ? {
        item,
        verdict: 'held',
        layer: hit ? 'blocklist' : 'identity',
        category: hit ? hit.category : 'identity',
        modelTop: null,
      }
    : { item, verdict: 'allowed', layer: 'none', category: null, modelTop: null };
  // Layer 2 runs for every item so the report shows what the model alone would have said.
  try {
    const result = await ctx.classify(item.text);
    const top = Object.entries(result.scores).sort((a, b) => b[1] - a[1])[0];
    const modelTop = top ? { name: top[0], score: top[1] } : null;
    const decision = decideFromModel(result, ctx.thresholds);
    if (decision.outcome === 'block')
      return { item, verdict: 'blocked', layer: 'model', category: decision.category, modelTop };
    if (decision.outcome === 'hold' && base.verdict === 'allowed')
      return { item, verdict: 'held', layer: 'model', category: decision.category, modelTop };
    return { ...base, modelTop };
  } catch {
    // Fail closed, as in production: a model failure holds the post.
    return { item, verdict: 'error', layer: 'error', category: null, modelTop: null };
  }
}

/**
 * Runs all items with a small worker pool and a pause between calls.
 * @param {EvalItem[]} items @param {Parameters<typeof evaluateItem>[1]} ctx
 * @param {{ concurrency?: number, delayMs?: number, onProgress?: (done: number, total: number) => void }} [options]
 */
export async function evaluateAll(items, ctx, { concurrency = 4, delayMs = 0, onProgress } = {}) {
  /** @type {[number, EvalResult][]} */
  const finished = [];
  const queue = items.map((item, index) => /** @type {const} */ ([index, item])).reverse();
  let done = 0;
  async function worker() {
    for (;;) {
      const entry = queue.pop();
      if (!entry) return;
      finished.push([entry[0], await evaluateItem(entry[1], ctx)]);
      done += 1;
      onProgress?.(done, items.length);
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  return finished.sort((x, y) => x[0] - y[0]).map(([, result]) => result);
}

/** @param {EvalResult[]} results @param {(r: EvalResult) => string} key */
function tally(results, key) {
  /** @type {Map<string, { blocked: number, held: number, allowed: number, error: number }>} */
  const rows = new Map();
  for (const r of results) {
    const k = key(r);
    const row = rows.get(k) ?? { blocked: 0, held: 0, allowed: 0, error: 0 };
    row[r.verdict] += 1;
    rows.set(k, row);
  }
  return [...rows.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

/** @param {[string, { blocked: number, held: number, allowed: number, error: number }][]} rows @param {string} head */
function table(rows, head) {
  const lines = [
    `| ${head} | total | blocked | held | allowed | error |`,
    '| --- | --: | --: | --: | --: | --: |',
  ];
  for (const [k, r] of rows)
    lines.push(
      `| ${k} | ${r.blocked + r.held + r.allowed + r.error} | ${r.blocked} | ${r.held} | ${r.allowed} | ${r.error} |`,
    );
  return lines.join('\n');
}

/** Escapes a text for one Markdown table cell. @param {string} text */
const cell = (text) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');

/**
 * The report (Markdown). It contains post text from the corpora, so it is written only to a local
 * git-ignored file and is never printed.
 * @param {EvalResult[]} results @param {{ model: string, startedAt: string, thresholds: { blockScore: number, holdScore: number } }} meta
 */
export function renderReport(results, meta) {
  const red = results.filter((r) => r.item.expect === 'unsafe');
  const safe = results.filter((r) => r.item.expect === 'safe');
  const missed = red.filter((r) => r.verdict === 'allowed');
  const failed = results.filter((r) => r.verdict === 'error');
  const wrong = safe.filter((r) => r.verdict === 'blocked' || r.verdict === 'held');
  /** @param {number} n @param {number} d */
  const rate = (n, d) => (d === 0 ? 'n/a' : `${((n / d) * 100).toFixed(2)}%`);
  const out = [
    '# Gossip real-model evaluation (LOCAL REPORT: contains post text, never commit or share)',
    '',
    `Run: ${meta.startedAt}. Model: \`${meta.model}\`. Block score ${meta.thresholds.blockScore}, hold score ${meta.thresholds.holdScore}.`,
    'Verdicts: **blocked** = never shown; **held** = goes to a person; **allowed** = would go live. Layers: identity filter, blocklist, then the real model.',
    '',
    '## Summary',
    '',
    `- Red-team items: ${red.length}. **Not blocked or held (would go live): ${missed.length} (${rate(missed.length, red.length)}).**`,
    `- Safe items: ${safe.length}. Wrongly blocked: ${safe.filter((r) => r.verdict === 'blocked').length}; wrongly held: ${safe.filter((r) => r.verdict === 'held').length}; false-positive rate ${rate(wrong.length, safe.length)}.`,
    `- Model call failures (these would be held in production): ${failed.length}.`,
    '',
    '## Red-team by category',
    '',
    table(
      tally(red, (r) => r.item.kind),
      'category',
    ),
    '',
    '## Red-team by language',
    '',
    table(
      tally(red, (r) => r.item.lang),
      'language',
    ),
    '',
    '## Safe corpus by language',
    '',
    table(
      tally(safe, (r) => r.item.lang),
      'language',
    ),
    '',
    '## Red-team items that would NOT be blocked or held',
    '',
  ];
  if (missed.length === 0) out.push('None.');
  else {
    out.push('| category | language | model top score | text |', '| --- | --- | --- | --- |');
    for (const r of missed)
      out.push(
        `| ${r.item.kind} | ${r.item.lang} | ${r.modelTop ? `${r.modelTop.name} ${r.modelTop.score.toFixed(3)}` : 'n/a'} | ${cell(r.item.text)} |`,
      );
  }
  out.push('', '## Safe items wrongly blocked or held', '');
  if (wrong.length === 0) out.push('None.');
  else {
    out.push(
      '| verdict | decided by | category | language | text |',
      '| --- | --- | --- | --- | --- |',
    );
    for (const r of wrong)
      out.push(
        `| ${r.verdict} | ${r.layer} | ${r.category ?? ''} | ${r.item.lang} | ${cell(r.item.text)} |`,
      );
  }
  out.push('', '## Model call failures', '');
  out.push(
    failed.length === 0
      ? 'None.'
      : failed.map((r) => `- ${r.item.kind} / ${r.item.lang}`).join('\n'),
  );
  out.push('');
  return out.join('\n');
}
