// @ts-check
import { describe, expect, it } from 'vitest';
import {
  checkFeedLink,
  checkFeedText,
  countLinks,
  linkRule,
  SCAN_RULES,
  scanMessage,
} from '../src/text-safety.js';

/** Phase 15B (ADR 0042): the shared text rules and the feed profile. */
describe('shared text rules (moved from chat, unchanged)', () => {
  it('keeps the chat scanning rules, ids and versions', () => {
    expect(SCAN_RULES.map((r) => `${r.id}@${r.version}`)).toEqual([
      'money_request@1',
      'sextortion@1',
      'minor_age@1',
      'threat@1',
    ]);
    expect(scanMessage('pay or I leak the video').map((r) => r.id)).toContain('sextortion');
  });

  it('keeps the chat link counting and rule', () => {
    expect(countLinks('see https://a.com and www.b.in and c.org')).toBe(3);
    expect(
      linkRule({ links: 3, senderPriorMessages: 10 }, { maxPerMessage: 2, freeAfter: 3 }),
    ).toMatch(/at most 2/);
  });
});

describe('the feed profile', () => {
  it('allows up to 2 https links and returns each with its domain', () => {
    const result = checkFeedText(
      'Register at https://forms.example.org/debate and see https://www.instagram.com/club',
    );
    expect(result.errors).toEqual([]);
    expect(result.links).toEqual([
      { url: 'https://forms.example.org/debate', host: 'forms.example.org' },
      { url: 'https://www.instagram.com/club', host: 'www.instagram.com' },
    ]);
  });

  it('refuses http, www and bare-domain links, shorteners, and a third link', () => {
    expect(checkFeedText('see http://example.org').errors).toContain('not_https');
    expect(checkFeedText('see www.example.org').errors).toContain('not_https');
    expect(checkFeedText('see example.com').errors).toContain('not_https');
    expect(checkFeedText('tickets https://bit.ly/x1').errors).toContain('shortener');
    expect(checkFeedText('tickets https://go.bit.ly/x1').errors).toContain('shortener');
    expect(
      checkFeedText('https://a.example.org https://b.example.org https://c.example.org').errors,
    ).toContain('too_many_links');
    // Extra shorteners add to the built-in list; they never replace it.
    expect(checkFeedLink('https://bit.ly/x', { shorteners: ['bad.example'] }).ok).toBe(false);
    expect(checkFeedLink('https://bad.example', { shorteners: ['bad.example'] })).toEqual({
      ok: false,
      reason: 'shortener',
    });
    expect(checkFeedText('custom https://sho.rt/x', { shorteners: ['sho.rt'] }).errors).toEqual([
      'shortener',
    ]);
  });

  it('sends scam-like text and blocked terms to review, never refusing them', () => {
    const money = checkFeedText('Send money to asha@okaxis to confirm your seat');
    expect(money.errors).toEqual([]);
    expect(money.review.map((r) => r.id)).toContain('money_request');
    expect(checkFeedText('Free beer at the fest!').review.map((r) => r.id)).toEqual([
      'blocked_term',
    ]);
    expect(checkFeedText('Our new club logo', { blockedTerms: ['logo'] }).review).toHaveLength(1);
    expect(checkFeedText('Debate finals on Friday in the main hall').review).toEqual([]);
    // Whole words only.
    expect(checkFeedText('Beerbohm reading circle').review).toEqual([]);
  });

  it('stays fast on long input (no catastrophic backtracking)', () => {
    const started = performance.now();
    checkFeedText(`${'a'.repeat(1990)} https://`);
    checkFeedText('www.'.repeat(500));
    expect(performance.now() - started).toBeLessThan(200);
  });
});
