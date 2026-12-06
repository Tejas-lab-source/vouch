// @ts-check
import { describe, expect, it } from 'vitest';
import { en } from '../src/index.js';

describe('Radar copy (Phase 18)', () => {
  const radar = Object.entries(en).filter(([key]) => key.startsWith('radar.'));

  it('has strings', () => {
    expect(radar.length).toBeGreaterThan(60);
  });

  it('never talks about distances, counts of people nearby, arrows or compass directions', () => {
    for (const [key, text] of radar) {
      expect(text, key).not.toMatch(/\b\d+\s?(m|km|metres?|meters?|miles?|feet|ft)\b/i);
      expect(text, key).not.toMatch(/people (nearby|around)|\d+ (people|students|nearby)/i);
      expect(text, key).not.toMatch(/[←→↑↓↖↗↘↙➜➔]|\b(north|south|east|west|compass|arrow)\b/i);
      expect(text, key).not.toMatch(/\b(latitude|longitude|coordinates?)\b.*\bshown\b/i);
    }
  });

  it('says plainly there is no map, only in the explainer', () => {
    const maps = radar.filter(([, text]) => /\bmap\b/i.test(text)).map(([key]) => key);
    expect(maps).toEqual(['radar.intro.noMap']);
  });
});
