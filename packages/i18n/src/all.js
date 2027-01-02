// @ts-check
import { enAdmin } from './en-admin.js';
import { en as enCore } from './en.js';
import { enEvents } from './en-events.js';
import { enFeed } from './en-feed.js';
import { enGames } from './en-games.js';
import { enGossip } from './en-gossip.js';
import { enRadar } from './en-radar.js';
import { enSearch } from './en-search.js';
import { enCollege } from './en-college.js';
import { enFace } from './en-face.js';
import { enSimple } from './en-simple.js';
import { enFreeNow } from './en-free-now.js';

/** Every English string, core and features (tests and tooling; never in a web bundle). */
export const en = Object.freeze({
  ...enCore,
  ...enRadar,
  ...enGossip,
  ...enSearch,
  ...enEvents,
  ...enGames,
  ...enAdmin,
  ...enFeed,
  ...enCollege,
  ...enFace,
  ...enSimple,
  ...enFreeNow,
});
