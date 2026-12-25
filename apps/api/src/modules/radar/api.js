// @ts-check

/**
 * Public in-process API of radar (Phase 18). Other modules call only this.
 * - `endSession(userId)`: ends the user's Radar session and removes them from every live set at
 *   once (idempotent). Later stages add the eligibility facts matching and safety need.
 * - `areasAdmin` (Phase 29): list, save and remove staff-named campus areas, audited.
 * @param {ReturnType<typeof import('./adapters/wiring.js').buildRadarHandlers>} handlers
 */
export function createRadarApi(handlers) {
  return {
    endSession: handlers.endSession,
    /** Phase 29: staff management of campus areas (the admin module checks the role). */
    areasAdmin: handlers.areasAdmin,
  };
}

/** @typedef {ReturnType<typeof createRadarApi>} RadarApi */
