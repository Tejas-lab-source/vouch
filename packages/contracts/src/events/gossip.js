// @ts-check
import { z } from 'zod';
import { CollegeId, GossipPostId } from '../common/ids.js';
import { Timestamp } from '../common/ids.js';
import { defineEvent } from './envelope.js';

/**
 * Gossip events (Phase 19, ADRs 0072 to 0078). **No payload names the author** (ADR 0072): a post
 * id and a category are all any consumer needs. Staff find the author only through the audited
 * admin action.
 */

export const gossipPostLive = defineEvent({
  name: 'gossip.post_live.v1',
  producer: 'gossip',
  description: 'A Gossip post passed every check (or a moderator approved it) and is live.',
  payload: z.strictObject({ postId: GossipPostId, collegeId: CollegeId, at: Timestamp }),
});

export const gossipPostHeld = defineEvent({
  name: 'gossip.post_held.v1',
  producer: 'gossip',
  description: 'A Gossip post went to the review queue (uncertain, or a check could not run).',
  payload: z.strictObject({ postId: GossipPostId, category: z.string().max(40), at: Timestamp }),
});

export const gossipPostBlocked = defineEvent({
  name: 'gossip.post_blocked.v1',
  producer: 'gossip',
  description: 'A Gossip post was blocked and not published.',
  payload: z.strictObject({ postId: GossipPostId, category: z.string().max(40), at: Timestamp }),
});

export const gossipThreatBlocked = defineEvent({
  name: 'gossip.threat_blocked.v1',
  producer: 'gossip',
  description:
    'A post that threatens violence was blocked. It is in the urgent staff queue under a legal ' +
    'hold. Notifications emails the staff alert address (post id only).',
  payload: z.strictObject({ postId: GossipPostId, at: Timestamp }),
});

export const gossipPostHidden = defineEvent({
  name: 'gossip.post_hidden.v1',
  producer: 'gossip',
  description: 'A live Gossip post was hidden pending review (reports, a re-scan, or staff).',
  payload: z.strictObject({
    postId: GossipPostId,
    reason: z.enum(['reports', 'rescan', 'staff', 'restriction']),
    at: Timestamp,
  }),
});

export const gossipEvents = [
  gossipPostLive,
  gossipPostHeld,
  gossipPostBlocked,
  gossipThreatBlocked,
  gossipPostHidden,
];
