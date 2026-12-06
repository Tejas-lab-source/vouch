// @ts-check
import { describe, expect, it } from 'vitest';
import { createRadarCrypto } from '../../../src/modules/radar/adapters/crypto.js';
import { displace, distanceM, isoWeek } from '../../../src/modules/radar/domain/cell.js';

const crypto = createRadarCrypto('z'.repeat(40), 'a'.repeat(40));

describe('the shown-position offset (ADR 0071)', () => {
  it('is within the configured radius, uniform over the disc, and zero when switched off', () => {
    let beyondHalf = 0;
    for (let i = 0; i < 2000; i += 1) {
      const o = crypto.offset(`person-${i}`, 'tdr1v9q', '2026-W50', 150);
      const r = Math.hypot(o.east, o.north);
      expect(r).toBeLessThanOrEqual(150);
      if (r > 75) beyondHalf += 1;
    }
    // Uniform over a disc: 75% of the points lie beyond half the radius.
    expect(beyondHalf / 2000).toBeGreaterThan(0.7);
    expect(beyondHalf / 2000).toBeLessThan(0.8);
    expect(crypto.offset('p', 'tdr1v9q', '2026-W50', 0)).toEqual({ east: 0, north: 0 });
  });

  it('depends only on the person, their true cell and the ISO week: never the viewer or the session', () => {
    const base = crypto.offset('person', 'tdr1v9q', '2026-W50', 150);
    expect(crypto.offset('person', 'tdr1v9q', '2026-W50', 150)).toEqual(base);
    expect(crypto.offset('person', 'tdr1v9r', '2026-W50', 150)).not.toEqual(base);
    expect(crypto.offset('person', 'tdr1v9q', '2026-W51', 150)).not.toEqual(base);
    expect(crypto.offset('someone', 'tdr1v9q', '2026-W50', 150)).not.toEqual(base);
    // The function has no viewer or session argument at all.
    expect(crypto.offset.length).toBe(4);
    // A different secret gives different offsets (an attacker cannot predict them).
    const other = createRadarCrypto('z'.repeat(40), 'b'.repeat(40));
    expect(other.offset('person', 'tdr1v9q', '2026-W50', 150)).not.toEqual(base);
  });

  it('moves a point by the stated number of metres', () => {
    const here = { lat: 12.9716, lng: 77.5946 };
    const moved = displace(here, 100, -60);
    expect(distanceM(here, moved)).toBeGreaterThan(115);
    expect(distanceM(here, moved)).toBeLessThan(118);
  });

  it('names ISO weeks (UTC), including the year boundary', () => {
    expect(isoWeek(new Date('2026-12-07T10:00:00Z'))).toBe('2026-W50');
    expect(isoWeek(new Date('2026-12-06T23:59:59Z'))).toBe('2026-W49');
    expect(isoWeek(new Date('2026-12-31T10:00:00Z'))).toBe('2026-W53');
    expect(isoWeek(new Date('2027-01-01T10:00:00Z'))).toBe('2026-W53');
    expect(isoWeek(new Date('2027-01-04T10:00:00Z'))).toBe('2027-W01');
  });
});
