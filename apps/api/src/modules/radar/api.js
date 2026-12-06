// @ts-check

/**
 * Public in-process API of radar (Phase 18). Other modules call only this.
 * - `endSession(userId)`: ends the user's Radar session and removes them from every live set at
 *   once (idempotent). Later stages add the eligibility facts matching and safety need.
 * @param {ReturnType<typeof import('./adapters/wiring.js').buildRadarHandlers>} handlers
 */
export function createRadarApi(handlers) {
  return {
    endSession: handlers.endSession,
  };
}

/** @typedef {ReturnType<typeof createRadarApi>} RadarApi */
