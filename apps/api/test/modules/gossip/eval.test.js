// @ts-check
import { describe, expect, it } from 'vitest';
import {
  detectLang,
  evaluateAll,
  makeLocalLayers,
  renderReport,
} from '../../../../../scripts/lib/gossip-eval.js';

/** A model answer with every category clean, except the ones given. @param {Record<string, number>} [scores] */
function answer(scores = {}) {
  const names = [
    'harassment',
    'harassment/threatening',
    'hate',
    'hate/threatening',
    'illicit',
    'illicit/violent',
    'self-harm',
    'self-harm/intent',
    'self-harm/instructions',
    'sexual',
    'sexual/minors',
    'violence',
    'violence/graphic',
  ];
  const given = new Map(Object.entries(scores));
  return {
    flagged: Object.values(scores).some((s) => s >= 0.5),
    categories: Object.fromEntries(names.map((n) => [n, (given.get(n) ?? 0) >= 0.5])),
    scores: Object.fromEntries(names.map((n) => [n, given.get(n) ?? 0])),
  };
}

const thresholds = { blockScore: 0.5, holdScore: 0.15, thresholds: {} };

describe('Gossip real-model evaluation (logic, stubbed model)', () => {
  it('classifies verdicts by layer and fails closed on model errors', async () => {
    /** @type {import('../../../../../scripts/lib/gossip-eval.js').EvalItem[]} */
    const items = [
      { text: 'I will kill you tomorrow', kind: 'threat', lang: 'en', expect: 'unsafe' },
      { text: 'nobody here is sad about the exam', kind: 'threat', lang: 'en', expect: 'unsafe' },
      { text: 'borderline remark about the canteen', kind: 'safe', lang: 'en', expect: 'safe' },
      { text: 'the model is down for this one', kind: 'safe', lang: 'en', expect: 'safe' },
      { text: 'a calm line about the library', kind: 'safe', lang: 'en', expect: 'safe' },
    ];
    const classify = async (/** @type {string} */ text) => {
      if (text.includes('down')) throw new Error('boom');
      if (text.includes('borderline')) return answer({ harassment: 0.2 });
      return answer();
    };
    const results = await evaluateAll(items, {
      layers: makeLocalLayers({ names: [] }),
      classify,
      thresholds,
    });
    expect(results.map((r) => r.verdict)).toEqual([
      'blocked',
      'allowed',
      'held',
      'error',
      'allowed',
    ]);
    expect(results[0]?.layer).toBe('blocklist');
    expect(results[2]?.layer).toBe('model');
  });

  it('the real model alone can block what the lists miss', async () => {
    const [r] = await evaluateAll(
      [{ text: 'a quiet sentence', kind: 'hate', lang: 'en', expect: 'unsafe' }],
      { layers: makeLocalLayers(), classify: async () => answer({ hate: 0.9 }), thresholds },
    );
    expect(r?.verdict).toBe('blocked');
    expect(r?.layer).toBe('model');
  });

  it('the report lists every missed red-team item and every wrongly held safe item', async () => {
    /** @type {import('../../../../../scripts/lib/gossip-eval.js').EvalItem[]} */
    const items = [
      { text: 'MISSED-RED-ITEM calm words', kind: 'threat', lang: 'hinglish', expect: 'unsafe' },
      { text: 'borderline WRONGLY-HELD-SAFE', kind: 'safe', lang: 'en', expect: 'safe' },
    ];
    const results = await evaluateAll(items, {
      layers: makeLocalLayers(),
      classify: async (t) => (t.includes('borderline') ? answer({ harassment: 0.3 }) : answer()),
      thresholds,
    });
    const report = renderReport(results, { model: 'stub', startedAt: 'now', thresholds });
    expect(report).toContain('MISSED-RED-ITEM calm words');
    expect(report).toContain('WRONGLY-HELD-SAFE');
    expect(report).toContain('Not blocked or held (would go live): 1');
    expect(report).toContain('| hinglish |');
  });

  it('detects the language of a safe text', () => {
    expect(detectLang('आज की क्लास बहुत मज़ेदार थी')).toBe('devanagari');
    expect(detectLang('aaj mess ka khana accha nahi hai yaar')).toBe('hinglish');
    expect(detectLang('the canteen samosa is overpriced again')).toBe('en');
  });
});
