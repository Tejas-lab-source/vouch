// @ts-check

/**
 * Public in-process API of search (Phase 21). Other modules call only this.
 * - `exportFor(userId)`: the person's own choice (DPDP export); never what they searched.
 * - `admin`: the staff calls the admin module wraps (role checks and audit are admin's).
 * - `discoverabilityOf(userId)`: the person's choice, for the staff user panel.
 * @param {ReturnType<typeof import('./adapters/wiring.js').buildSearchHandlers>} handlers
 */
export function createSearchApi(handlers) {
  return {
    discoverabilityOf: handlers.discoverabilityOf,
    admin: {
      listAnomalies: handlers.staff.listAnomalies,
      getAnomaly: handlers.staff.getAnomaly,
      reviewAnomaly: handlers.staff.reviewAnomaly,
    },
  };
}

/** @typedef {ReturnType<typeof createSearchApi>} SearchApi */
