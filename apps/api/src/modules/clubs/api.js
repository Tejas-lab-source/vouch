// @ts-check

/**
 * Public in-process API of clubs (Phase 15B). Other modules call only this:
 * - `admin`: the staff side (club access requests, clubs, posters; Stage 2 adds posts and
 *   pins), each taking the staff member's id and audit trail
 * - Stage 2: `lawfulExport(userId)` for the lawful-request `clubs` scope
 * Reports reach clubs through the safety.contentEvidence and safety.contentAction pipelines,
 * not this API, so safety never depends on clubs (ADR 0041).
 * @param {any} handlers
 */
export function createClubsApi(handlers) {
  return {
    admin: handlers.admin,
    lawfulExport: handlers.lawfulExport ?? (async () => ({})),
  };
}
