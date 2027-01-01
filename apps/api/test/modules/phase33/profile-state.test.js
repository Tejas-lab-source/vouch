// @ts-check
import { ProfileState } from '@vouch/contracts';
import { describe, expect, it } from 'vitest';
import { profileStateOf } from '../../../src/modules/profiles/domain/profile-state.js';

/**
 * Phase 33, Stage 8 (found by the end-to-end journey): on the simple rules the completion keeps
 * the contract's fixed nine items (`total: 9`, which older clients expect), and the percentage
 * counts only what is required, so a simple profile can reach 100%.
 */
describe('profileState on the simple rules', () => {
  it('keeps total 9 and matches the response contract', () => {
    const state = profileStateOf(
      { status: 'pending' },
      ['photos'],
      { approved: 0, inReview: 0 },
      { lifestyle: false },
      true,
    );
    expect(state.completion.total).toBe(9);
    expect(() => ProfileState.parse(state)).not.toThrow();
  });

  it('reaches 100% without a bio or prompts, and counts filled optional items in done', () => {
    const state = profileStateOf({ status: 'active' }, [], { approved: 2, inReview: 0 }, {}, true);
    expect(state.completion.percent).toBe(100);
    expect(state.completion.total).toBe(9);
    expect(state.completion.done).toBeLessThanOrEqual(9);
    expect(() => ProfileState.parse(state)).not.toThrow();
  });

  it('is unchanged on the old rules', () => {
    const state = profileStateOf(
      { status: 'pending' },
      ['photos', 'bio'],
      { approved: 1, inReview: 1 },
      { lifestyle: true },
    );
    expect(state.completion).toMatchObject({ done: 7, total: 9, percent: 77 });
  });
});
