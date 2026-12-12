// @ts-check
import { createDiscoveryStores } from '../pg/stores.js';

/**
 * Event handlers for discovery's consumers (inbox transaction as `vouch_discovery`). Deck edits
 * are idempotent Redis work; interaction rows are written in the same transaction as the inbox
 * row, so an event is applied once (ADR 0054).
 * @param {ReturnType<typeof import('../../application/consumers.js').makeDiscoveryConsumers>} consumers
 * @param {ReturnType<typeof import('../../application/interactions.js').makeInteractions>['consumers']} interactions
 * @param {ReturnType<typeof import('../../application/taste.js').makeTaste>['consumers']} taste  Phase 17, Stage 2: taste counters (Redis; a failure is logged, never thrown).
 * @param {ReturnType<typeof import('../../application/experiments.js').makeExperiments>['consumers']} [experiments]  Phase 17, Stage 4: report marks.
 * @returns {Map<string, import('../../../../platform/events/consume.js').EventHandler>}
 */
export function discoveryEventHandlers(consumers, interactions, taste, experiments) {
  /** @param {import('../../../../platform/events/consume.js').EventContext} context */
  const scopeOf = ({ tx }) => ({ stores: createDiscoveryStores(tx) });
  return new Map([
    [
      'user.blocked.v1',
      async (payload, context) => {
        await consumers.onUserBlocked(payload);
        await interactions.onUserBlocked(payload, scopeOf(context));
      },
    ],
    [
      'match.created.v1',
      async (payload, context) => {
        await consumers.onMatchCreated(payload);
        await interactions.onMatchCreated(payload, scopeOf(context));
      },
    ],
    ['profile.updated.v1', async (payload) => void (await consumers.onProfileUpdated(payload))],
    ['discovery.settings_changed.v1', (payload) => consumers.onSettingsChanged(payload)],
    ['photo.approved.v1', (payload) => consumers.onPhotoApproved(payload)],
    ['profile.onboarded.v1', (payload) => consumers.onProfileOnboarded(payload)],
    [
      'deck.served.v1',
      async (payload, context) => {
        await interactions.onDeckServed(payload, scopeOf(context));
        await taste.onDeckServed(payload);
      },
    ],
    [
      'discovery.signals.v1',
      (payload, context) => interactions.onSignals(payload, scopeOf(context)),
    ],
    [
      'swipe.recorded.v1',
      async (payload, context) => {
        await interactions.onSwipeRecorded(payload, scopeOf(context));
        await taste.onSwipeRecorded(payload);
      },
    ],
    [
      'match.unmatched.v1',
      (payload, context) => interactions.onMatchUnmatched(payload, scopeOf(context)),
    ],
    [
      'conversation.milestone.v1',
      (payload, context) => interactions.onMilestone(payload, scopeOf(context)),
    ],
    [
      'report.created.v1',
      async (payload, context) => {
        await experiments?.onReportCreated(payload, scopeOf(context));
      },
    ],
    [
      'user.deleted.v1',
      async (payload, context) => {
        await interactions.onUserDeleted(payload, scopeOf(context));
        await taste.onUserDeleted(payload, scopeOf(context));
      },
    ],
  ]);
}
