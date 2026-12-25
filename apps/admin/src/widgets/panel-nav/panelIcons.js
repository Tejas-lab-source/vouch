// @ts-check
import { icons } from '@vouch/ui-web';

/** Phase 28 (ICONS.md, admin set): a 16 px icon per console entry, by panel id. */
const BY_ID = new Map([
  ['safety.priority-cases', icons.priority],
  ['safety.reports', icons.reports],
  ['safety.content-reports', icons.reports],
  ['safety.chat-flags', icons.reports],
  ['safety.photo-reviews', icons.photoReview],
  ['safety.verification-requests', icons.idVerification],
  ['safety.verification-reviews', icons.idVerification],
  ['safety.bans', icons.bans],
  ['safety.restrictions', icons.restrictions],
  ['safety.restrictions-review', icons.restrictions],
  ['safety.appeals', icons.grievances],
  ['discovery.experiments', icons.rankingTests],
  ['discovery.metrics', icons.metrics],
  ['discovery.metrics-daily', icons.metrics],
  ['discovery.fairness', icons.fairness],
  ['discovery.fairness-monthly', icons.fairness],
  ['events.approvals', icons.eventApprovals],
  ['events.host-applications', icons.eventApprovals],
  ['admin.audit-log', icons.auditLog],
  ['admin.flags', icons.featureFlags],
  ['admin.grievances', icons.grievances],
  ['admin.deletions', icons.overdueDeletions],
  ['admin.lawful-requests', icons.lawfulRequests],
  ['users.lookup', icons.userLookup],
  ['lawful.record', icons.lawfulRequests],
  ['experiment.start', icons.rankingTests],
  ['radar.areas', icons.radar],
]);

/** A fallback by section, for entries without their own icon. */
const BY_MODULE = new Map([
  ['identity', icons.userLookup],
  ['safety', icons.safety],
  ['discovery', icons.discover],
  ['chat', icons.chats],
  ['gossip', icons.gossip],
  ['events', icons.events],
  ['clubs', icons.clubs],
  ['search', icons.search],
  ['radar', icons.radar],
  ['admin', icons.auditLog],
]);

/** @param {string} id @param {string} module */
export function panelIcon(id, module) {
  return BY_ID.get(id) ?? BY_MODULE.get(module) ?? icons.info;
}
