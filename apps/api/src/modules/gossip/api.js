// @ts-check

/**
 * Public in-process API of gossip (Phase 19). Other modules call only this.
 * - `feedItems(viewer, room)`: Gossip cards for the club feed (ADR 0077); no author.
 * - `admin`: the staff calls the admin module wraps (role checks and audit are admin's).
 * - `moderateText(collegeId, text)`: Phase 23, 'pass' | 'hold' | 'block' (fail closed).
 * - `lawfulExport(userId)`: what the author wrote, for the lawful-request tool only.
 * @param {ReturnType<typeof import('./adapters/wiring.js').buildGossipHandlers>} handlers
 */
export function createGossipApi(handlers) {
  return {
    feedItems: handlers.feedItems,
    // Phase 25 (ADR 0122): the Gossip tab of the unified feed is the `GET /v1/gossip` list.
    list: handlers.listGossip,
    moderateText: handlers.moderateText,
    lawfulExport: handlers.lawfulExport,
    admin: {
      listPosts: handlers.staff.listPosts,
      decide: handlers.staff.decide,
      remove: handlers.staff.remove,
      legalHold: handlers.staff.legalHold,
      revealAuthor: handlers.staff.revealAuthor,
      restrictAuthor: handlers.staff.restrictAuthor,
      listNicknames: handlers.staff.listNicknames,
      createNickname: handlers.staff.createNickname,
      updateNickname: handlers.staff.updateNickname,
      deleteNickname: handlers.staff.deleteNickname,
      listBlocklist: handlers.staff.listBlocklist,
      addTerm: handlers.staff.addTerm,
      updateTerm: handlers.staff.updateTerm,
      removeTerm: handlers.staff.removeTerm,
      listColleges: handlers.staff.listColleges,
      exportCorpus: handlers.staff.exportCorpus,
    },
  };
}

/** @typedef {ReturnType<typeof createGossipApi>} GossipApi */
