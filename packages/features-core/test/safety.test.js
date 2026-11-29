// @ts-check
import { describe, expect, it } from 'vitest';
import { appealTokenOf, conversationAsText, unacknowledged } from '../src/safety/index.js';

describe('Phase 15A safety helpers', () => {
  it('reads the appeal-only token from ACCOUNT_BANNED only', () => {
    const token = 'a'.repeat(43);
    expect(appealTokenOf({ code: 'ACCOUNT_BANNED', details: { appealToken: token } })).toBe(token);
    expect(appealTokenOf({ code: 'ACCOUNT_BANNED' })).toBeNull();
    expect(appealTokenOf({ code: 'FORBIDDEN', details: { appealToken: token } })).toBeNull();
    expect(appealTokenOf(null)).toBeNull();
  });

  it('shows unacknowledged warnings, oldest first', () => {
    const items = [
      { warningId: 'b', reason: 'x', acknowledgedAt: null, createdAt: '2026-11-29T10:00:00Z' },
      { warningId: 'a', reason: 'x', acknowledgedAt: null, createdAt: '2026-11-28T10:00:00Z' },
      {
        warningId: 'c',
        reason: 'x',
        acknowledgedAt: '2026-11-29T11:00:00Z',
        createdAt: '2026-11-27T10:00:00Z',
      },
    ];
    expect(unacknowledged(items).map((w) => w.warningId)).toEqual(['a', 'b']);
  });

  it('formats a downloaded conversation as plain text evidence', () => {
    const text = conversationAsText(
      {
        conversationId: 'c1',
        exportedAt: '2026-11-29T10:00:00Z',
        otherName: 'Kabir',
        messages: [
          { seq: 1, from: 'them', body: 'pay or else', createdAt: '2026-11-29T09:00:00Z' },
          { seq: 2, from: 'me', body: 'no', createdAt: '2026-11-29T09:01:00Z' },
        ],
      },
      { me: 'Me', them: 'Them' },
    );
    expect(text).toContain('[2026-11-29T09:00:00Z] Kabir: pay or else');
    expect(text).toContain('[2026-11-29T09:01:00Z] Me: no');
    expect(text.startsWith('Vouch conversation c1')).toBe(true);
  });
});
