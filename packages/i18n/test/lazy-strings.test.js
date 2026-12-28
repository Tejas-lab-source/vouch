// @ts-check
import { describe, expect, it } from 'vitest';
import { en as core } from '../src/en.js';
import { enAdmin } from '../src/en-admin.js';
import { enEvents } from '../src/en-events.js';
import { enGames } from '../src/en-games.js';
import { enGossip } from '../src/en-gossip.js';
import { enRadar } from '../src/en-radar.js';
import { enSearch } from '../src/en-search.js';
import { enFace } from '../src/en-face.js';
import { tx } from '../src/index.js';

const FEATURES = {
  radar: enRadar,
  gossip: enGossip,
  search: enSearch,
  events: enEvents,
  games: enGames,
  admin: enAdmin,
  face: enFace,
};

describe('feature strings load with their feature (bundle budget)', () => {
  it('keeps every feature key out of the core catalog, each in exactly one feature catalog', () => {
    const prefixes = Object.keys(FEATURES);
    for (const key of Object.keys(core)) {
      expect(prefixes.includes(key.split('.')[0]), key).toBe(false);
    }
    const seen = new Set();
    for (const [prefix, catalog] of Object.entries(FEATURES)) {
      expect(Object.keys(catalog).length).toBeGreaterThan(20);
      for (const key of Object.keys(catalog)) {
        expect(key.startsWith(`${prefix}.`), key).toBe(true);
        expect(seen.has(key), key).toBe(false);
        seen.add(key);
      }
    }
  });

  it('a feature key is unknown until its catalog registers, then translates', async () => {
    expect(() => tx('radar.title')).toThrow(/missing string/);
    expect(tx('app.name')).toBe('Vouch');
    await import('../src/strings/radar.js');
    expect(tx('radar.title')).toBe(enRadar['radar.title']);
    expect(() => tx('events.title')).toThrow(/missing string/);
  });
});
