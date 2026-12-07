// @ts-check
import { describe, expect, it } from 'vitest';
import { checkCdnRules, PRIVATE_PREFIXES } from '../../../../scripts/check-cdn-rules.js';

describe('CDN rule check (ADR 0082)', () => {
  it('covers backups, id-cards and private-photos', () => {
    expect(PRIVATE_PREFIXES).toEqual(
      expect.arrayContaining(['backups/', 'id-cards/', 'private-photos/']),
    );
  });

  it('passes when every private prefix answers 403', async () => {
    const results = await checkCdnRules({
      cdn: 'https://cdn.test/',
      fetch: /** @type {any} */ (async () => ({ status: 403 })),
    });
    expect(results.every((r) => r.ok)).toBe(true);
  });

  it('fails for a prefix the CDN serves', async () => {
    const results = await checkCdnRules({
      cdn: 'https://cdn.test',
      fetch: /** @type {any} */ (
        async (/** @type {string} */ url) => ({
          status: url.includes('/private-photos/') ? 200 : 403,
        })
      ),
    });
    expect(results.filter((r) => !r.ok).map((r) => r.prefix)).toEqual(['private-photos/']);
  });
});
