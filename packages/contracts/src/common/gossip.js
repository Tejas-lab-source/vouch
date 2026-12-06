// @ts-check
import { z } from 'zod';

/**
 * Gossip constants shared by the API and the clients (Phase 19, ADRs 0072 to 0078).
 */

/**
 * The version of the Gossip consent text (ADR 0072). It is stored with the consent record and is
 * separate from the privacy notice version, which Gossip does not change. A new text gets a new
 * version and Gossip asks for consent again (only Gossip).
 */
export const GOSSIP_CONSENT_VERSION = '2026-12-gossip-draft-1';

/** The only reactions. One per person per post. */
export const GossipReaction = z.enum(['laugh', 'fire', 'wow', 'coffee', 'eyes']);

/** Reasons offered when reporting a post (a fixed list: no free text in v1). */
export const GossipReportReason = z.enum([
  'names_someone',
  'threat',
  'sexual',
  'self_harm',
  'hate',
  'harassment',
  'false_claim',
  'other',
]);

/**
 * What the poster is told about their own post. `identity` carries the rule (never the word);
 * the two `support_*` kinds carry resources from configuration; `community_rules` is deliberately
 * generic (it never names the category).
 */
export const GossipNoticeKind = z.enum([
  'none',
  'checking',
  'under_review',
  'identity',
  'community_rules',
  'support_self_harm',
  'support_sexual_violence',
]);

/** The identity rules a poster can fix (ADR 0074). */
export const GossipIdentityRule = z.enum([
  'name',
  'phone',
  'email',
  'handle',
  'link',
  'roll',
  'room',
]);

/** A poster's view of the state of a post. */
export const GossipPostStatus = z.enum([
  'checking',
  'live',
  'under_review',
  'not_published',
  'expired',
]);

/** Counts per reaction. */
export const GossipReactionCounts = z.strictObject({
  laugh: z.int().min(0),
  fire: z.int().min(0),
  wow: z.int().min(0),
  coffee: z.int().min(0),
  eyes: z.int().min(0),
});

/** Categories a blocklist term can have (ADR 0073). */
export const GossipBlocklistCategory = z.enum([
  'threat',
  'sexual_violence',
  'self_harm',
  'hate',
  'harassment',
  'sexual',
  'drugs',
  'accusation',
  'misinformation',
  'name',
]);
