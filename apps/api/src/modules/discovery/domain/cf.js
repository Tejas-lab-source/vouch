// @ts-check

/**
 * Collaborative filtering (Phase 17, Stage 3, ADR 0061), pure. Each student has two vectors of 32
 * numbers: `vector` (what they like) and `appeal` (how others like them). The chance that a likes
 * b is `vector[a] · appeal[b]`; the score is the geometric mean of both directions.
 */

export const DIMS = 32;
const DAY_MS = 24 * 3600 * 1000;

/**
 * @typedef {object} ModelRecord
 * @property {number} version
 * @property {Date | string} trainedAt
 * @property {number} users
 * @property {number} swipes
 * @property {boolean} usable  The trainer's verdict.
 * @property {Record<string, any>} metrics
 */

/**
 * Whether a model may be used. The trainer's own verdict is checked again here with the API's
 * settings, so a model that was fine for the trainer's configuration but not this one, or one
 * that is too old, is never used: collaborative filtering switches itself off.
 * @param {ModelRecord | null | undefined} model
 * @param {{ minUsers: number, minSwipes: number, minLift: number, maxAgeDays: number, now: Date }} gates
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function modelUsable(model, gates) {
  if (!model) return { ok: false, reason: 'no model' };
  if (!model.usable) return { ok: false, reason: 'the trainer did not approve it' };
  if (model.users < gates.minUsers) return { ok: false, reason: 'too few students' };
  if (model.swipes < gates.minSwipes) return { ok: false, reason: 'too few swipes' };
  const lift = Number(model.metrics?.lift);
  if (!Number.isFinite(lift) || lift < gates.minLift)
    return { ok: false, reason: 'lift too small' };
  const age = gates.now.getTime() - new Date(model.trainedAt).getTime();
  if (!(age >= -DAY_MS) || age > gates.maxAgeDays * DAY_MS) return { ok: false, reason: 'too old' };
  return { ok: true };
}

/** @param {readonly number[]} a @param {readonly number[]} b */
function dot(a, b) {
  let sum = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) sum += (a.at(i) ?? 0) * (b.at(i) ?? 0);
  return sum;
}

const clamp01 = (/** @type {number} */ x) => Math.min(1, Math.max(0, x));

/**
 * The reciprocal score of two students, or null when either has no vectors (a student who joined
 * after the last training, or who opted out).
 * @param {{ vector: readonly number[], appeal: readonly number[] } | null | undefined} a
 * @param {{ vector: readonly number[], appeal: readonly number[] } | null | undefined} b
 */
export function cfScore(a, b) {
  if (!a || !b) return null;
  return Math.sqrt(clamp01(dot(a.vector, b.appeal)) * clamp01(dot(b.vector, a.appeal)));
}
