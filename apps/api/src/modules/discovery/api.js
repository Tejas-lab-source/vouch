// @ts-check

/**
 * Public in-process API of discovery. Other modules call only this.
 * - `nextCards(viewerId)`: the next page of up to 10 cards (the read path behind `GET /v1/deck`).
 * - `wasServed(viewerId, targetId)`: whether the target was served to the viewer in the last
 *   24 hours (`discovery:served:{uid}`); matching validates swipes with it (Phase 8).
 * - `eligibleAmong(viewerId, ids, { seenExempt })`: Phase 18 (Radar): which of `ids` may be shown to
 *   the viewer right now (read check, preferences, dealbreakers); person id → public id.
 * - `gendersOf(ids)`: Phase 34 (Free now): person id → gender code (0 = woman), active profiles only.
 * @param {{ nextCards: (viewerId: string) => Promise<{ cards: unknown[] }>, wasServed: (viewerId: string, targetId: string) => Promise<boolean>, eligibleAmong: (viewerId: string, ids: readonly string[], options?: { seenExempt?: ReadonlySet<string> }) => Promise<Map<string, string>>, gendersOf: (ids: readonly string[]) => Promise<Map<string, number>>, experiments: { admin: any } }} handlers
 */
export function createDiscoveryApi({
  nextCards,
  wasServed,
  eligibleAmong,
  gendersOf,
  experiments,
}) {
  // `admin`: the staff side of experiments, metrics and the fairness report (Phase 17, ADR 0062).
  return { nextCards, wasServed, eligibleAmong, gendersOf, admin: experiments.admin };
}
