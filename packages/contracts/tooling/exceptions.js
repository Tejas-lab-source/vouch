// @ts-check
/* eslint-disable security/detect-object-injection -- walks trusted, build-time JSON Schema
   snapshots by key; no user input reaches this module. */
import { compareSchemas } from './diff.js';

/**
 * Reviewed, one-time exceptions to the contract diff. Each entry matches ONE breaking change
 * exactly (path and message); nothing here is a pattern or a prefix. Every other breaking
 * change, on any other path or with any other message, still fails `contracts:diff`.
 *
 * Remove an entry once the change it covers is on `main` (the check reports unused entries).
 */

/** @typedef {{ path: string, message: string }} BreakingChange */
/** @typedef {BreakingChange & { reason: string }} DiffException */

/**
 * Empty: the five Phase 26 entries (v1 `host` and admin `clubLink` no longer nullable) were
 * removed once that change was on `main` (PR #49, merged 2026-12-14). See
 * docs/audits/PHASE_26_AUDIT.md ("Contracts: v1 restored, one-time diff exception").
 * @type {readonly DiffException[]}
 */
export const DIFF_EXCEPTIONS = Object.freeze([]);

/**
 * The schema at a diff path such as `http.getEvent.response.host` or
 * `http.adminListClubRequests.response.items[].clubLink`, or undefined.
 * @param {Record<string, any>} snapshot @param {string} path
 */
function schemaAt(snapshot, path) {
  const [kind, id, part, ...rest] = path.split('.');
  /** @type {any} */
  let node = snapshot[kind]?.[id]?.[part];
  for (const raw of rest) {
    const array = raw.endsWith('[]');
    node = node?.properties?.[array ? raw.slice(0, -2) : raw];
    if (array) node = node?.items;
  }
  return node;
}

/**
 * True when `after` is exactly the non-null option of a nullable `before` (`X | null` → `X`):
 * nothing inside it changed in a breaking way. Anything else is not the reviewed change.
 * @param {any} before @param {any} after @param {string} path
 */
function isNullRemovedOnly(before, after, path) {
  const options = before?.anyOf ?? before?.oneOf;
  if (!Array.isArray(options) || options.length !== 2 || !after || after.anyOf || after.oneOf) {
    return false;
  }
  const rest = options.filter((o) => !(o && o.type === 'null' && Object.keys(o).length === 1));
  if (rest.length !== 1) return false;
  /** @type {BreakingChange[]} */
  const inner = [];
  compareSchemas(rest[0], after, 'output', path, inner);
  return inner.length === 0;
}

/**
 * Splits breaking changes into those a reviewed exception covers and the rest, and lists the
 * exceptions nothing matched. A change is excused only when its path and message match an
 * entry exactly AND the new schema there is the old one minus `null`, unchanged otherwise.
 * @param {readonly BreakingChange[]} breaking
 * @param {Record<string, any>} before  Snapshot of the base (main).
 * @param {Record<string, any>} after  Snapshot built from the current code.
 * @param {readonly DiffException[]} [exceptions]
 * @returns {{ failing: BreakingChange[], excused: BreakingChange[], unused: DiffException[] }}
 */
export function applyDiffExceptions(breaking, before, after, exceptions = DIFF_EXCEPTIONS) {
  const key = (/** @type {BreakingChange} */ c) => `${c.path}\u0000${c.message}`;
  const allowed = new Set(exceptions.map(key));
  const seen = new Set();
  /** @type {BreakingChange[]} */
  const failing = [];
  /** @type {BreakingChange[]} */
  const excused = [];
  for (const change of breaking) {
    const ok =
      allowed.has(key(change)) &&
      isNullRemovedOnly(schemaAt(before, change.path), schemaAt(after, change.path), change.path);
    if (ok) {
      excused.push(change);
      seen.add(key(change));
    } else {
      failing.push(change);
    }
  }
  return { failing, excused, unused: exceptions.filter((e) => !seen.has(key(e))) };
}
