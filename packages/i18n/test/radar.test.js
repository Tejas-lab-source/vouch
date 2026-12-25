// @ts-check
import { describe, expect, it } from 'vitest';
import { en } from '../src/all.js';

describe('Radar copy (Phase 18)', () => {
  const radar = Object.entries(en).filter(([key]) => key.startsWith('radar.'));

  it('has strings', () => {
    expect(radar.length).toBeGreaterThan(60);
  });

  it('never talks about distances, counts of people nearby, arrows or compass directions', () => {
    // Phase 29 (ADR 0137): the consent text names how coarse YOUR OWN rounding is (about 150 m);
    // that one line is the only distance anywhere, and it is never another person's distance.
    const distances = radar
      .filter(([, text]) => /\b\d+\s?(m|km|metres?|meters?|miles?|feet|ft)\b/i.test(text))
      .map(([key]) => key);
    expect(distances).toEqual(['radar.intro.snapped']);
    for (const [key, text] of radar) {
      if (key !== 'radar.intro.snapped') {
        expect(text, key).not.toMatch(/\b\d+\s?(m|km|metres?|meters?|miles?|feet|ft)\b/i);
      }
      expect(text, key).not.toMatch(/people (nearby|around)|\d+ (people|students|nearby)/i);
      expect(text, key).not.toMatch(/[←→↑↓↖↗↘↙➜➔]|\b(north|south|east|west|compass|arrow)\b/i);
      expect(text, key).not.toMatch(/\b(latitude|longitude|coordinates?)\b.*\bshown\b/i);
    }
  });

  it('mentions a map only for the campus activity map, and says it never shows people (Phase 29)', () => {
    const maps = radar.filter(([, text]) => /\bmap\b/i.test(text)).map(([key]) => key);
    for (const key of maps) expect(key, key).toMatch(/^radar\.(map\.|intro\.noMap$)/);
    const explain = new Map(radar);
    expect(explain.get('radar.intro.noMap')).toMatch(/never a person/);
    expect(explain.get('radar.map.hint')).toMatch(/never shows people/);
  });
});
