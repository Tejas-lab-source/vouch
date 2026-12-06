// @ts-check
import { describe, expect, it } from 'vitest';
import {
  bandOf,
  cellCentre,
  distanceM,
  encodeCell,
} from '../../../src/modules/radar/domain/cell.js';
import { applyCrowdRule } from '../../../src/modules/radar/domain/crowd.js';

/**
 * Trilateration simulation (Phase 18, Stage 3, ADR 0071). An attacker who fakes their position
 * asks "what band is the target in?" from many places and keeps every grid cell that is still
 * consistent with all the answers. The target never moves. Only the pure rules are used (cell
 * centres, bands, the crowd rule), so a full search over a 4 km square takes a few seconds.
 *
 * What it shows is recorded in the assertions as a floor: if a change to the rules lets an
 * attacker narrow the target further than this, the test fails and the change needs an owner
 * decision. The numbers are the residual risk written up in ADR 0071.
 */
const HOME = { lat: 12.9716, lng: 77.5946 };
const STEP = 0.00137;
/** Every cell in a 4 km square around the campus: the attacker knows roughly where the campus is. */
const CELLS = (() => {
  const seen = new Set();
  for (let i = -14; i <= 14; i += 1) {
    for (let j = -14; j <= 14; j += 1) {
      seen.add(encodeCell(HOME.lat + i * STEP, HOME.lng + j * STEP));
    }
  }
  return [...seen];
})();
const CENTRE = new Map(CELLS.map((c) => [c, cellCentre(c)]));
const TARGET = encodeCell(HOME.lat + 2 * STEP, HOME.lng - STEP);

/**
 * What the attacker sees from `vantage` for a target in `cell` when `crowd` people (the target
 * and `crowd - 1` others in the same cell) are eligible for the attacker: the band, or "none".
 * @param {string} vantage @param {string} cell @param {number} crowd
 */
function observe(vantage, cell, crowd) {
  const band = bandOf(
    distanceM(/** @type {any} */ (CENTRE.get(vantage)), /** @type {any} */ (CENTRE.get(cell))),
  );
  if (!band) return 'none';
  return /** @type {any} */ (
    applyCrowdRule(
      Array.from({ length: crowd }, () => ({ band })),
      3,
    )[0]
  ).band;
}
/** Cells consistent with every observation of the target. @param {string[]} vantages @param {number} crowd */
function feasibleAfter(vantages, crowd) {
  let feasible = CELLS;
  for (const v of vantages) {
    const seen = observe(v, TARGET, crowd);
    feasible = feasible.filter((cell) => observe(v, cell, crowd) === seen);
  }
  return feasible.length;
}
/** An attacker who picks each next vantage cell to split the remaining candidates best. @param {number} steps @param {number} crowd */
function adaptiveFeasible(steps, crowd) {
  let feasible = CELLS;
  for (let step = 0; step < steps && feasible.length > 1; step += 1) {
    let best = CELLS[0] ?? '';
    let bestWorst = Infinity;
    for (const v of CELLS) {
      /** @type {Map<string, number>} */
      const groups = new Map();
      for (const cell of feasible) {
        const key = observe(v, cell, crowd);
        groups.set(key, (groups.get(key) ?? 0) + 1);
      }
      const worst = Math.max(...groups.values());
      if (worst < bestWorst) {
        bestWorst = worst;
        best = v;
      }
    }
    const seen = observe(best, TARGET, crowd);
    feasible = feasible.filter((cell) => observe(best, cell, crowd) === seen);
  }
  return feasible.length;
}

describe('trilateration against a stationary target (ADR 0071)', () => {
  it('a lone target is never "very close" or "nearby", from any place on the whole grid', () => {
    const bands = new Set(CELLS.map((v) => observe(v, TARGET, 1)));
    expect([...bands].sort()).toEqual(['around', 'none']);
  });

  it('two people in a cell never produce "very close"; three do', () => {
    expect(new Set(CELLS.map((v) => observe(v, TARGET, 2))).has('very_close')).toBe(false);
    expect(new Set(CELLS.map((v) => observe(v, TARGET, 3))).has('very_close')).toBe(true);
  });

  it('an attacker who walks the 8 allowed cells of one hour (a 3 by 3 grid) learns the target is in a small area, not a cell', () => {
    const grid = [];
    for (const i of [-4, 0, 4]) {
      for (const j of [-4, 0, 4]) {
        if (i || j) grid.push(encodeCell(HOME.lat + i * STEP, HOME.lng + j * STEP));
      }
    }
    expect(grid).toHaveLength(8);
    // Recorded result: 3 candidate cells (about 400 m across) for a lone person and for a crowd.
    // Floor, not a goal: a weaker rule would go below it.
    expect(feasibleAfter(grid, 1)).toBeGreaterThanOrEqual(3);
    expect(feasibleAfter(grid, 3)).toBeGreaterThanOrEqual(3);
  });

  it('RESIDUAL RISK (ADR 0071): a perfectly adaptive attacker with faked positions pins the cell after 8 to 10 observations', () => {
    // Recorded numbers (cells left): lone 68 / 17 / 4 / 1 after 4 / 6 / 8 / 10 observations;
    // crowd of 3: 12 / 2 / 1 after 4 / 6 / 8. These are floors: the rules must not make it worse.
    expect(adaptiveFeasible(4, 1)).toBeGreaterThanOrEqual(68);
    expect(adaptiveFeasible(4, 3)).toBeGreaterThanOrEqual(12);
    expect(adaptiveFeasible(6, 1)).toBeGreaterThanOrEqual(17);
  }, 120_000);
});
