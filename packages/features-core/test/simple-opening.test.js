// @ts-check
import { describe, expect, it } from 'vitest';
import { timeLeft } from '../src/simple/opening.js';

describe('Phase 33 Stage 6: opening countdown', () => {
  it('splits the time left into days, hours, minutes and seconds', () => {
    const now = Date.UTC(2027, 0, 1, 0, 0, 0);
    const at = new Date(now + ((2 * 24 + 3) * 3600 + 4 * 60 + 5) * 1000);
    expect(timeLeft(at, now)).toEqual({ days: 2, hours: 3, minutes: 4, seconds: 5, done: false });
  });
  it('is never negative, and done once the date has passed or is missing', () => {
    const now = Date.UTC(2027, 0, 1);
    expect(timeLeft(new Date(now - 1000), now)).toMatchObject({ days: 0, seconds: 0, done: true });
    expect(timeLeft(null, now).done).toBe(true);
    expect(timeLeft('not a date', now).done).toBe(true);
  });
});
