// @ts-check
import admin from './admin/manifest.js';
import chat from './chat/manifest.js';
import clubs from './clubs/manifest.js';
import discovery from './discovery/manifest.js';
import events from './events/manifest.js';
import gossip from './gossip/manifest.js';
import identity from './identity/manifest.js';
import matching from './matching/manifest.js';
import media from './media/manifest.js';
import notifications from './notifications/manifest.js';
import profiles from './profiles/manifest.js';
import radar from './radar/manifest.js';
import safety from './safety/manifest.js';
import search from './search/manifest.js';

/**
 * The explicit, ordered list of production modules (ARCHITECTURE.md 6.2). A new module is
 * one line here. `_example` is test-only and never listed.
 * @type {import('../platform/registry.js').Manifest[]}
 */
export default [
  identity,
  profiles,
  media,
  clubs,
  safety,
  radar,
  gossip,
  discovery,
  matching,
  search,
  events,
  chat,
  notifications,
  admin,
];
