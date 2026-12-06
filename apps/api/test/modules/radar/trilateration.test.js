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

  it('without the offset, a perfectly adaptive attacker pins the cell after 8 to 10 observations (the baseline that led to the offset)', () => {
    expect(adaptiveFeasible(4, 1)).toBeGreaterThanOrEqual(68);
    expect(adaptiveFeasible(4, 3)).toBeGreaterThanOrEqual(12);
    expect(adaptiveFeasible(6, 1)).toBeGreaterThanOrEqual(17);
  }, 120_000);
});

/**
 * With the offset (Stage 3b). The attacker does not know the secret, so for every cell they
 * consider every offset up to the radius (91 sampled offsets per cell) and keep the cells for
 * which SOME offset fits all their observations. They pick each vantage point to split the
 * remaining possibilities as evenly as possible (the strongest attacker the model allows).
 * Because the offset is the same for every viewer, session and account, looking again or from
 * a second account adds nothing but more vantage points; the budgets of observations are the
 * ones the limits allow: 4 distinct cells an hour and 12 in 24 hours per account.
 */
describe('trilateration with the keyed offset (ADR 0071, Stage 3b)', () => {
  const RADIUS = 150;
  const KX = 111_320 * Math.cos((HOME.lat * Math.PI) / 180);
  const KY = 110_574;
  const planar = CELLS.map((c) => {
    const p = /** @type {any} */ (CENTRE.get(c));
    return { x: (p.lng - HOME.lng) * KX, y: (p.lat - HOME.lat) * KY };
  });
  /** @type {[number, number][]} */
  const offsets = [[0, 0]];
  for (let k = 1; k <= 5; k += 1) {
    const n = 6 * k;
    for (let a = 0; a < n; a += 1) {
      offsets.push([
        ((RADIUS * k) / 5) * Math.cos((a * 2 * Math.PI) / n),
        ((RADIUS * k) / 5) * Math.sin((a * 2 * Math.PI) / n),
      ]);
    }
  }
  const hypotheses = planar.flatMap((c, cell) =>
    offsets.map(([ox, oy]) => ({ cell, x: c.x + (ox ?? 0), y: c.y + (oy ?? 0) })),
  );
  const vantages = planar.filter((_, i) => i % 3 === 0);
  /** What the attacker sees: 0 = nobody, otherwise the band (a lone person is only ever "around"). */
  const see = (
    /** @type {number} */ vx,
    /** @type {number} */ vy,
    /** @type {number} */ x,
    /** @type {number} */ y,
    /** @type {boolean} */ lone,
  ) => {
    const d = Math.hypot(vx - x, vy - y);
    if (d >= 1000) return 0;
    if (lone) return 1;
    return d < 250 ? 3 : d < 500 ? 2 : 1;
  };
  /**
   * Candidate cells after `steps` observations of a target in planar cell `at` shown at `shift`.
   * @param {{ cell: number, east: number, north: number }} target @param {number[]} checkpoints @param {boolean} lone
   */
  function adaptive(target, checkpoints, lone) {
    const tx = /** @type {any} */ (planar[target.cell]).x + target.east;
    const ty = /** @type {any} */ (planar[target.cell]).y + target.north;
    let alive = hypotheses;
    /** @type {Map<number, number>} */
    const result = new Map();
    for (let step = 1; step <= Math.max(...checkpoints); step += 1) {
      let best = vantages[0];
      let bestWorst = Infinity;
      for (const v of vantages) {
        /** @type {Map<number, number>} */
        const groups = new Map();
        for (const h of alive) {
          const o = see(v.x, v.y, h.x, h.y, lone);
          groups.set(o, (groups.get(o) ?? 0) + 1);
        }
        const worst = Math.max(...groups.values());
        if (worst < bestWorst) {
          bestWorst = worst;
          best = v;
        }
      }
      const seen = see(/** @type {any} */ (best).x, /** @type {any} */ (best).y, tx, ty, lone);
      alive = alive.filter(
        (h) =>
          see(/** @type {any} */ (best).x, /** @type {any} */ (best).y, h.x, h.y, lone) === seen,
      );
      if (checkpoints.includes(step)) result.set(step, new Set(alive.map((h) => h.cell)).size);
    }
    return result;
  }
  const cellAt = (/** @type {number} */ i, /** @type {number} */ j) =>
    CELLS.indexOf(encodeCell(HOME.lat + i * STEP, HOME.lng + j * STEP));
  // Five targets, in different places and with different offsets, so no number rests on luck.
  const TARGETS = [
    { cell: cellAt(2, -1), east: RADIUS * 0.66 * Math.cos(1), north: RADIUS * 0.66 * Math.sin(1) },
    { cell: cellAt(-5, 4), east: RADIUS * Math.cos(3), north: RADIUS * Math.sin(3) },
    { cell: cellAt(0, 0), east: RADIUS * 0.2 * Math.cos(5), north: RADIUS * 0.2 * Math.sin(5) },
    {
      cell: cellAt(7, -6),
      east: RADIUS * 0.9 * Math.cos(0.3),
      north: RADIUS * 0.9 * Math.sin(0.3),
    },
    { cell: cellAt(-3, -8), east: RADIUS * 0.5 * Math.cos(4), north: RADIUS * 0.5 * Math.sin(4) },
  ];

  it('limits the attacker to 4 observations an hour, 8 with two colluding accounts, 12 a day (24 with two); the worst case of five targets', () => {
    /** @type {Map<string, number>} */
    const worst = new Map();
    for (const lone of [true, false]) {
      for (const target of TARGETS) {
        const found = adaptive(target, [4, 8, 12, 16, 24], lone);
        for (const [steps, cells] of found) {
          const key = `${lone ? 'lone' : 'crowd'}:${steps}`;
          worst.set(key, Math.min(worst.get(key) ?? Infinity, cells));
        }
      }
    }
    // Candidate cells left at the SMALLEST over the five targets (the attacker's best case).
    //   one account, 1 hour (4 observations):            lone 54, crowd of 3: 17
    //   two colluding accounts, 1 hour (8):              lone 8,  crowd of 3: 6
    //   one account, 6 or 24 hours (12, the daily cap):  lone 6,  crowd of 3: 3
    //   two colluding accounts, 6 or 24 hours (24):      lone 2,  crowd of 3: 3
    // (16 observations, the old daily cap: lone 2, crowd of 3: 3.)
    // Floors: a weaker rule would go below them and need an owner decision.
    expect(worst.get('lone:4')).toBeGreaterThanOrEqual(54);
    expect(worst.get('crowd:4')).toBeGreaterThanOrEqual(17);
    expect(worst.get('lone:8')).toBeGreaterThanOrEqual(8);
    expect(worst.get('crowd:8')).toBeGreaterThanOrEqual(6);
    expect(worst.get('lone:12')).toBeGreaterThanOrEqual(6);
    expect(worst.get('crowd:12')).toBeGreaterThanOrEqual(3);
    expect(worst.get('lone:24')).toBeGreaterThanOrEqual(2);
    expect(worst.get('crowd:24')).toBeGreaterThanOrEqual(3);
  }, 300_000);
});
