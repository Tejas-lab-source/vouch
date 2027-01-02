// @ts-check

import { hiGames } from './hi-games.js';
import { hiGossip } from './hi-gossip.js';
import { hiPrivacy } from './hi-privacy.js';
import { hiCore } from './hi-core.js';
import { hiEvents } from './hi-events.js';
import { hiSearch } from './hi-search.js';
import { hiDiscovery } from './hi-discovery.js';
import { hiFeed } from './hi-feed.js';
import { hiCollege } from './hi-college.js';
import { hiRadar } from './hi-radar.js';
import { hiFace } from './hi-face.js';
import { hiSimple } from './hi-simple.js';
import { hiFreeNow } from './hi-free-now.js';

/**
 * All Hindi strings (Phase 15A help + later features), loaded on demand. Hindi (Phase 15A): the victim help screen only, for now. NEEDS REVIEW by a native speaker
 * before launch (owner decision: Hindi marked for review). Keys not here fall back to English.
 * @type {Partial<Record<import('./translator.js').MessageKey, string>>}
 */
export const hi = {
  ...hiCore,
  ...hiGossip,
  ...hiPrivacy,
  ...hiSearch,
  ...hiGames,
  ...hiDiscovery,
  ...hiEvents,
  ...hiFeed,
  ...hiCollege,
  ...hiRadar,
  ...hiFace,
  ...hiSimple,
  ...hiFreeNow,
};
