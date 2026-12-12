// @ts-check
import { enFeed } from '../en-feed.js';
import { registerStrings } from '../translator.js';

/** Importing this registers the redesigned feed's strings (done by the feed chunk). */
registerStrings(enFeed);
