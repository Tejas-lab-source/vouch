// @ts-check
import { writeFileSync } from 'node:fs';
import { test } from '@playwright/test';
import { matchedPair } from './flows.js';

/**
 * Phase 15B (owner decision D5): opening Chats after the app loads must not get slower when chat
 * and the realtime client are lazy-loaded. Measured, not asserted against a fixed number (it is
 * machine-dependent): run with `E2E_PERF=1` on the build before and after, and compare.
 *
 * For each of 5 runs: reload the signed-in app, wait for the first screen, then open Chats
 * (a) at once and (b) after 2 s idle, and open the conversation. With and without a slow
 * network (100 ms latency, 10 Mbit/s), so a chunk fetched late would show.
 */
test.skip(!process.env.E2E_PERF, 'set E2E_PERF=1 to measure');
test.describe.configure({ timeout: 600_000 });

const median = (/** @type {number[]} */ values) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

test('time to open Chats after the app loads', async ({ browser }) => {
  const { a } = await matchedPair(browser, { woman: 'Perf', man: 'Timer' });
  const page = a.page;
  const cdp = await page.context().newCDPSession(page);
  /** @type {Map<string, Record<string, number[]>>} */
  const results = new Map();

  for (const network of ['fast', 'slow']) {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: network === 'slow' ? 100 : 0,
      downloadThroughput: network === 'slow' ? (10 * 1024 * 1024) / 8 : -1,
      uploadThroughput: network === 'slow' ? (5 * 1024 * 1024) / 8 : -1,
    });
    /** @type {Record<string, number[]>} */
    const runs = { firstScreen: [], chatsAtOnce: [], chatsAfterIdle: [], conversation: [] };
    for (let i = 0; i < 5; i += 1) {
      for (const idle of [false, true]) {
        await page.goto('/');
        const started = Date.now();
        // waitFor (not expect's retry with back-off), so the time is the time it took.
        await page.getByRole('link', { name: 'Chats', exact: true }).waitFor();
        if (!idle) runs.firstScreen?.push(Date.now() - started);
        if (idle) await page.waitForTimeout(2000);
        const clicked = Date.now();
        await page.getByRole('link', { name: 'Chats', exact: true }).click();
        await page.getByRole('list').getByRole('button', { name: 'Timer' }).first().waitFor();
        (idle ? runs.chatsAfterIdle : runs.chatsAtOnce)?.push(Date.now() - clicked);
        if (idle) {
          const opened = Date.now();
          await page.getByRole('list').getByRole('button', { name: 'Timer' }).first().click();
          await page.getByRole('heading', { name: 'Timer', exact: true }).waitFor();
          runs.conversation?.push(Date.now() - opened);
        }
      }
    }
    results.set(
      network,
      Object.fromEntries(Object.entries(runs).map(([k, v]) => [k, [median(v), ...v]])),
    );
  }
  const out = new URL('../test-results/perf-chats.json', import.meta.url);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed results path
  writeFileSync(out, JSON.stringify(Object.fromEntries(results), null, 2));
  process.stdout.write(`PERF_CHATS ${JSON.stringify(Object.fromEntries(results))}\n`);
});
