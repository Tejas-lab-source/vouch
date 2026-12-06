// @ts-check
import { describe, expect, it } from 'vitest';
import { applyCrowdRule, speedMps } from '../../../src/modules/radar/domain/crowd.js';

const BANDS = ['very_close', 'nearby', 'around'];
const person = (/** @type {'very_close' | 'nearby' | 'around'} */ band, id = 0) => ({ id, band });

describe('crowd rule (ADR 0064)', () => {
  it('shows "very close" only with at least the crowd minimum of people very close', () => {
    expect(applyCrowdRule([person('very_close')], 3).map((p) => p.band)).toEqual(['around']);
    expect(
      applyCrowdRule([person('very_close'), person('very_close')], 3).map((p) => p.band),
    ).toEqual(['nearby', 'nearby']);
    expect(
      applyCrowdRule([person('very_close'), person('very_close'), person('very_close')], 3).map(
        (p) => p.band,
      ),
    ).toEqual(['very_close', 'very_close', 'very_close']);
  });

  it('a single person left in "nearby" is shown as "around"; two are left alone', () => {
    expect(applyCrowdRule([person('nearby')], 3).map((p) => p.band)).toEqual(['around']);
    expect(applyCrowdRule([person('nearby'), person('nearby')], 3).map((p) => p.band)).toEqual([
      'nearby',
      'nearby',
    ]);
    // One very close person moved to nearby joins a person already there.
    expect(applyCrowdRule([person('very_close'), person('nearby')], 3).map((p) => p.band)).toEqual([
      'nearby',
      'nearby',
    ]);
    expect(applyCrowdRule([person('around')], 3).map((p) => p.band)).toEqual(['around']);
  });

  it('bands only ever widen, never narrow (random crowds), and the input is not changed', () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    for (let run = 0; run < 500; run += 1) {
      const people = Array.from({ length: Math.floor(random() * 9) }, (_, id) =>
        person(
          /** @type {'very_close' | 'nearby' | 'around'} */ (BANDS.at(Math.floor(random() * 3))),
          id,
        ),
      );
      const copy = JSON.stringify(people);
      const out = applyCrowdRule(people, 3);
      expect(JSON.stringify(people)).toBe(copy);
      for (const [i, p] of out.entries()) {
        expect(BANDS.indexOf(p.band)).toBeGreaterThanOrEqual(
          BANDS.indexOf(/** @type {any} */ (people.at(i)).band),
        );
      }
      // A lone person is never very close.
      if (people.length === 1) expect(out[0]?.band).not.toBe('very_close');
    }
  });
});

describe('speed between two positions (ADR 0071)', () => {
  it('forgives both accuracies and counts at least one second', () => {
    expect(speedMps(1000, 0, 0, 10)).toBe(100);
    expect(speedMps(1000, 200, 200, 10)).toBe(60);
    expect(speedMps(300, 200, 200, 10)).toBe(0);
    expect(speedMps(1000, 0, 0, 0)).toBe(1000);
  });
});
