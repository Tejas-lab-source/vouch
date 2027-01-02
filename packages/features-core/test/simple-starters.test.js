// @ts-check
import '@vouch/i18n/simple';
import { INTEREST_LABELS } from '../../i18n/src/catalog-labels.js';
import { describe, expect, it } from 'vitest';
import { sharedThings, starterMessages } from '../src/simple/starters.js';

describe('Phase 33 Stage 5: shared things and chat starters', () => {
  it('shared things: interests first, then languages, at most two; nothing the card does not show', () => {
    const mine = { interests: [1, 2, 3], languages: [7] };
    expect(sharedThings(mine, { interests: [3, 9], languages: [7] })).toEqual([
      { kind: 'interest', id: 3 },
      { kind: 'language', id: 7 },
    ]);
    expect(sharedThings(mine, { interests: [1, 2, 3] })).toHaveLength(2);
    // A preview card without interests shares nothing.
    expect(sharedThings(mine, {})).toEqual([]);
    expect(sharedThings(null, { interests: [1] })).toEqual([]);
  });

  it('three or four starters, always with a hello; none is empty', () => {
    const none = starterMessages([], { name: 'Asha' });
    expect(none.length).toBeGreaterThanOrEqual(3);
    expect(none.map((s) => s.id)).toContain('hello');
    const [one, two] = Object.keys(INTEREST_LABELS).map(Number);
    const full = starterMessages(
      [
        { kind: 'interest', id: Number(one) },
        { kind: 'interest', id: Number(two) },
      ],
      { name: 'Asha', prompts: [{ promptId: 1 }] },
    );
    expect(full).toHaveLength(4);
    expect(full.every((s) => s.text.length > 0 && !s.text.includes('simple.'))).toBe(true);
    expect(new Set(full.map((s) => s.id)).size).toBe(4);
  });
});
