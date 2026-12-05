// @ts-check
import { describe, expect, it } from 'vitest';
import { v2Fields } from '../../../src/modules/profiles/application/views.js';

describe('v2Fields: what another person may see (ADR 0052)', () => {
  /** @param {string | null} visibility */
  const card = (visibility) =>
    v2Fields(
      /** @type {any} */ ({
        relationshipStyle: 'polyamory',
        relationshipStyleVisibility: visibility,
        dealbreakers: ['smoking'],
      }),
    );

  it('the relationship style is on a card only when its owner chose "profile"', () => {
    expect(card('profile')).toMatchObject({ relationshipStyle: 'polyamory' });
    expect(card('matching_only')).not.toHaveProperty('relationshipStyle');
    expect(card('hidden')).not.toHaveProperty('relationshipStyle');
    expect(card(null)).not.toHaveProperty('relationshipStyle');
  });

  it('dealbreakers are never on a card', () => {
    expect(JSON.stringify(card('profile'))).not.toContain('dealbreakers');
  });
});
