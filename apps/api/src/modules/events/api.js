// @ts-check

/**
 * Public in-process API of events (Phase 23). Other modules call only this.
 * - `feedItems(viewerId)`: capped event cards for the club feed; never an address.
 * - `exportFor(userId)`: the person's own events data (DPDP export); never anyone else's.
 * - `admin`: the staff calls the admin module wraps (role checks and audit are admin's).
 * @param {ReturnType<typeof import('./adapters/wiring.js').buildEventsHandlers>} handlers
 */
export function createEventsApi(handlers) {
  return {
    feedItems: handlers.feedItems,
    feedPage: handlers.feedPage,
    admin: {
      listHostApplications: handlers.hostApplications.list,
      decideHostApplication: handlers.hostApplications.decide,
      hostApplicationDocument: handlers.hostApplications.document,
      listApprovals: handlers.approvals.list,
      decideEvent: handlers.approvals.decide,
      cancelEvent: handlers.approvals.cancel,
      listRatingFlags: handlers.flags.listFlags,
      resolveRatingFlag: handlers.flags.resolveFlag,
      listCategories: handlers.catalog.list,
      putCategory: handlers.catalog.put,
      listLocalities: handlers.catalog.listLocalities,
      putLocality: handlers.catalog.putLocality,
      listAddressAccess: handlers.addressAccess.list,
    },
  };
}

/** @typedef {ReturnType<typeof createEventsApi>} EventsApi */
