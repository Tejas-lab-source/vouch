// @ts-check
import { describe, expect, it } from 'vitest';
import {
  KIND,
  kindName,
  MAX_ROW_AGE_MS,
  partitionStart,
  rowTime,
} from '../../../src/modules/discovery/domain/interactions.js';

describe('interaction kinds (Phase 16, ADR 0054)', () => {
  it('codes are fixed, distinct and round-trip; a report has none', () => {
    expect(Object.values(KIND).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const [name, code] of Object.entries(KIND)) expect(kindName(code)).toBe(name);
    expect(Object.keys(KIND).some((name) => /report/i.test(name))).toBe(false);
    expect(kindName(99)).toBe('unknown');
  });

  it('a row is stamped with the event time, never in the future, never older than 25 days', () => {
    const now = new Date('2026-12-05T12:00:00.000Z');
    expect(rowTime('2026-12-05T11:00:00.000Z', now).toISOString()).toBe('2026-12-05T11:00:00.000Z');
    expect(rowTime('2027-01-01T00:00:00.000Z', now).toISOString()).toBe(now.toISOString());
    expect(rowTime('2025-01-01T00:00:00.000Z', now).getTime()).toBe(now.getTime() - MAX_ROW_AGE_MS);
    expect(rowTime('garbage', now).toISOString()).toBe(now.toISOString());
  });

  it('partition names parse to their first day, and nothing else does', () => {
    expect(partitionStart('interactions_y2026m12')?.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(partitionStart('interactions_y2026m1')).toBeNull();
    expect(partitionStart('interactions_held')).toBeNull();
    expect(partitionStart('interactions_y2026m12; DROP TABLE x')).toBeNull();
  });
});
