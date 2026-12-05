// @ts-check

/**
 * The kinds of interaction rows (ADR 0054), as the smallint stored in `discovery.interactions`.
 * Codes are stable and never reused. Reports are deliberately absent: a report removes someone,
 * it is never a taste signal.
 */
export const KIND = Object.freeze({
  impression: 1,
  profile_open: 2,
  photos_viewed_3plus: 3,
  like: 4,
  pass: 5,
  match: 6,
  unmatch: 7,
  block: 8,
  both_replied: 9,
  ten_messages: 10,
});

/** @type {Map<number, string>} */
const BY_CODE = new Map(Object.entries(KIND).map(([name, code]) => [code, name]));

/** @param {number} code */
export const kindName = (code) => BY_CODE.get(code) ?? 'unknown';

/**
 * A row is never older than this when written: the oldest partition that always exists is last
 * month's, and an event delayed longer than that is still stored (as 25 days old at most).
 */
export const MAX_ROW_AGE_MS = 25 * 24 * 3600 * 1000;

/**
 * The time a row is stored with: the event's own time, but never in the future and never older
 * than `MAX_ROW_AGE_MS`.
 * @param {string | Date} at @param {Date} now
 */
export function rowTime(at, now) {
  const t = new Date(at).getTime();
  const ms = Math.min(
    Math.max(Number.isNaN(t) ? now.getTime() : t, now.getTime() - MAX_ROW_AGE_MS),
    now.getTime(),
  );
  return new Date(ms);
}

/** Months of a partition name, `interactions_y2026m12` → first day (UTC) or null. */
const PARTITION_NAME = /^interactions_y(\d{4})m(\d{2})$/;
/** @param {string} name */
export function partitionStart(name) {
  const m = PARTITION_NAME.exec(name);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
}
