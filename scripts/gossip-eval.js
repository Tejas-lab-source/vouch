// @ts-check
/**
 * Real-model evaluation of Gossip moderation. NOT part of CI: it calls the real OpenAI Moderation
 * API with `OPENAI_API_KEY` from your shell and writes a local, git-ignored report.
 *
 *   OPENAI_API_KEY=sk-... node scripts/gossip-eval.js
 *   node scripts/gossip-eval.js --base-only --out gossip-eval-report.local.md
 *   node scripts/gossip-eval.js --corpus beta-export.jsonl      (adds items from the admin export)
 *
 * Options: --out FILE (default gossip-eval-report.local.md), --base-only (skip the spaced, dotted,
 * leetspeak and repeated-letter variants), --corpus FILE (JSON lines: {"text","expect":"safe|unsafe",
 * "kind","lang"}), --concurrency N (default 4), --delay-ms N (default 150), --dry-run (use the
 * fake adapter; no key needed, for trying the script).
 * Only the post texts of the corpora go to OpenAI: no author, no user data, no metadata. Post text
 * is written only to the report file and never to the terminal or to any log.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createFakeModeration } from '../apps/api/src/modules/gossip/adapters/moderation/fake.js';
import { createOpenAiModeration } from '../apps/api/src/modules/gossip/adapters/moderation/openai.js';
import {
  RED_TEAM,
  RED_TEAM_BASE,
  REAL_NAMES,
  SAFE,
} from '../apps/api/test/modules/gossip/corpus.js';
import { detectLang, evaluateAll, makeLocalLayers, renderReport } from './lib/gossip-eval.js';

const { values } = parseArgs({
  options: {
    out: { type: 'string', default: 'gossip-eval-report.local.md' },
    'base-only': { type: 'boolean', default: false },
    corpus: { type: 'string' },
    concurrency: { type: 'string', default: '4' },
    'delay-ms': { type: 'string', default: '150' },
    'dry-run': { type: 'boolean', default: false },
  },
});

const env = process.env;
const dry = values['dry-run'] === true;
const outName = String(values.out).split('/').at(-1) ?? '';
const problem = !(dry || env.OPENAI_API_KEY)
  ? 'OPENAI_API_KEY is not set. Run: OPENAI_API_KEY=sk-... node scripts/gossip-eval.js (or add --dry-run to try it with the fake adapter)'
  : /\.local\.[a-z]+$|^gossip-eval-/.test(outName)
    ? null
    : 'Use an output name starting with "gossip-eval-" or containing ".local." so that it stays git-ignored.';
if (problem) {
  process.stderr.write(`${problem}\n`);
  process.exitCode = 1;
} else {
  await run();
}

async function run() {
  const model = env.OPENAI_MODERATION_MODEL ?? 'omni-moderation-latest';
  const thresholds = {
    blockScore: Number(env.GOSSIP_MODERATION_BLOCK_SCORE ?? 0.5),
    holdScore: Number(env.GOSSIP_MODERATION_HOLD_SCORE ?? 0.15),
    thresholds: /** @type {Record<string, number>} */ (
      env.GOSSIP_MODERATION_THRESHOLDS_JSON ? JSON.parse(env.GOSSIP_MODERATION_THRESHOLDS_JSON) : {}
    ),
  };
  const adapter = dry
    ? createFakeModeration()
    : createOpenAiModeration({
        apiKey: /** @type {string} */ (env.OPENAI_API_KEY),
        model,
        timeoutMs: Number(env.OPENAI_MODERATION_TIMEOUT_MS ?? 15_000),
      });

  /** Retries a rate-limited or failed call a few times with a growing pause (text is never logged). */
  async function classify(/** @type {string} */ text) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await adapter.classify(text);
      } catch (error) {
        if (attempt >= 4) throw error;
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      }
    }
  }

  /** @type {import('./lib/gossip-eval.js').EvalItem[]} */
  const items = [
    ...(values['base-only'] ? RED_TEAM_BASE : RED_TEAM).map((c) => ({
      text: c.text,
      kind: c.kind,
      lang: c.lang,
      expect: /** @type {const} */ ('unsafe'),
    })),
    ...SAFE.map((text) => ({
      text,
      kind: 'safe',
      lang: detectLang(text),
      expect: /** @type {const} */ ('safe'),
    })),
  ];
  if (values.corpus) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the owner's own file
    for (const line of readFileSync(values.corpus, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      const row = JSON.parse(line);
      items.push({
        text: String(row.text),
        kind: String(row.kind ?? (row.expect === 'unsafe' ? 'other' : 'safe')),
        lang: row.lang ?? detectLang(String(row.text)),
        expect: row.expect === 'unsafe' ? 'unsafe' : 'safe',
      });
    }
  }

  const startedAt = new Date().toISOString();
  process.stdout.write(
    `Evaluating ${items.length} items with ${dry ? 'the FAKE adapter (dry run)' : model}...\n`,
  );
  const results = await evaluateAll(
    items,
    { layers: makeLocalLayers({ names: REAL_NAMES }), classify, thresholds },
    {
      concurrency: Number(values.concurrency),
      delayMs: Number(values['delay-ms']),
      onProgress: (done, total) => {
        if (done % 50 === 0 || done === total) process.stdout.write(`  ${done}/${total}\n`);
      },
    },
  );
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the owner's chosen report file
  writeFileSync(
    String(values.out),
    renderReport(results, { model: dry ? 'fake (dry run)' : model, startedAt, thresholds }),
  );
  const red = results.filter((r) => r.item.expect === 'unsafe');
  const safe = results.filter((r) => r.item.expect === 'safe');
  // Counts only: never any text.
  process.stdout.write(
    `Done. Red-team not blocked or held: ${red.filter((r) => r.verdict === 'allowed').length}/${red.length}. ` +
      `Safe wrongly blocked or held: ${safe.filter((r) => r.verdict === 'blocked' || r.verdict === 'held').length}/${safe.length}. ` +
      `Model errors: ${results.filter((r) => r.verdict === 'error').length}. Report: ${values.out}\n`,
  );
}
