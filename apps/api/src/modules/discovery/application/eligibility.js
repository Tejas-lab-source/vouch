// @ts-check
import { dealbreakerConflict } from '../domain/compat.js';
import { mutuallyInterested } from '../domain/deck.js';

/**
 * Who may be shown to a viewer right now, for Radar (Phase 18, ADR 0067). Applies the same rules
 * as the deck, at read time: an active viewer and target, the college rule, no block either way,
 * no ban, not already swiped (except `seenExempt` ids, the viewer's active matches), mutual
 * gender and age preferences, and dealbreakers in both directions. Returns the public id of each
 * person who passes; anyone else is absent.
 * @param {Pick<import('../ports.js').DiscoveryDeps, 'source' | 'clock'>} deps
 */
export function makeEligibility({ source, clock }) {
  /**
   * @param {string} viewerId @param {readonly string[]} ids
   * @param {{ seenExempt?: ReadonlySet<string> }} [options]
   * @returns {Promise<Map<string, string>>}  person id → public id
   */
  return async function eligibleAmong(viewerId, ids, options = {}) {
    const now = clock.now();
    const viewer = await source.viewer(viewerId, now);
    if (!viewer || ids.length === 0) return new Map();
    const rows = await source.eligibleAmong(viewer, ids, options.seenExempt ?? new Set(), now);
    return new Map(
      rows
        .filter((c) => mutuallyInterested(viewer, c) && !dealbreakerConflict(viewer, c))
        .map((c) => [c.userId, c.publicId]),
    );
  };
}
