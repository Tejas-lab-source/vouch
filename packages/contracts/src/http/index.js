// @ts-check
import { adminEndpoints } from './admin.js';
import { campusEndpoints } from './campus.js';
import { chatEndpoints } from './chat.js';
import { clubsEndpoints } from './clubs.js';
import { discoveryEndpoints } from './discovery.js';
import { eventsEndpoints } from './events.js';
import { eventsAdminEndpoints } from './events-admin.js';
import { gameEndpoints } from './games.js';
import { freeNowEndpoints } from './free-now.js';
import { adminMeetEndpoints, meetEndpoints } from './meet.js';
import { gossipAdminEndpoints, gossipEndpoints } from './gossip.js';
import { identityEndpoints } from './identity.js';
import { mediaEndpoints } from './media.js';
import { matchingEndpoints } from './matching.js';
import { notificationsEndpoints } from './notifications.js';
import { platformEndpoints } from './platform.js';
import { profilesEndpoints } from './profiles.js';
import { radarEndpoints } from './radar.js';
import { safetyEndpoints } from './safety.js';
import { searchEndpoints } from './search.js';

/** Every v1 REST endpoint, grouped by owning module. */
export const ENDPOINTS = Object.freeze([
  ...identityEndpoints,
  ...campusEndpoints,
  ...platformEndpoints,
  ...profilesEndpoints,
  ...mediaEndpoints,
  ...discoveryEndpoints,
  ...matchingEndpoints,
  ...chatEndpoints,
  ...gameEndpoints,
  ...freeNowEndpoints,
  ...meetEndpoints,
  ...safetyEndpoints,
  ...notificationsEndpoints,
  ...clubsEndpoints,
  ...radarEndpoints,
  ...gossipEndpoints,
  ...gossipAdminEndpoints,
  ...searchEndpoints,
  ...eventsEndpoints,
  ...eventsAdminEndpoints,
  ...adminEndpoints,
  ...adminMeetEndpoints,
]);

const seen = new Set();
for (const endpoint of ENDPOINTS) {
  const route = `${endpoint.method} ${endpoint.path}`;
  if (seen.has(endpoint.id) || seen.has(route))
    throw new Error(`duplicate endpoint: ${endpoint.id} (${route})`);
  seen.add(endpoint.id).add(route);
}

export * from './admin.js';
export * from './campus.js';
export * from './chat.js';
export * from './games.js';
export * from './free-now.js';
export * from './meet.js';
export * from './clubs.js';
export * from './discovery.js';
export * from './endpoint.js';
export * from './events.js';
export * from './events-admin.js';
export * from './gossip.js';
export * from './identity.js';
export * from './matching.js';
export * from './media.js';
export * from './notifications.js';
export * from './platform.js';
export * from './profiles.js';
export * from './radar.js';
export * from './safety.js';
export * from './search.js';
