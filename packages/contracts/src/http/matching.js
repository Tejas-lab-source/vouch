// @ts-check
import { z } from 'zod';
import { ProfileCard } from '../common/entities.js';
import { PromptId } from '../catalogs/profile.js';
import { ConversationId, MatchId, PublicUserId, SwipeId, Timestamp } from '../common/ids.js';
import { page, PageQuery } from '../common/pagination.js';
import { defineEndpoint, EmptyBody } from './endpoint.js';

/** Phase 33 (`likes.target.v1`): what a like points at, as the liker picks it. */
export const LikedItemPick = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('photo'), index: z.int().min(0).max(5) }),
  z.strictObject({ kind: z.literal('prompt'), promptId: PromptId }),
]);

/** Phase 33: what the other person liked of yours, shown after a match. */
export const LikedItem = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('photo'), photoId: z.string().min(1).max(64) }),
  z.strictObject({ kind: z.literal('prompt'), promptId: PromptId }),
]);

export const swipe = defineEndpoint({
  id: 'swipe',
  module: 'matching',
  method: 'POST',
  path: '/v1/swipes',
  auth: 'user',
  summary: 'Like or pass a card that was served in the deck.',
  description:
    'Idempotent on `swipeId`: a retry returns the original result. The target must have been ' +
    'served to the caller (NOT_SERVED otherwise). A mutual like creates exactly one match.',
  idempotency: 'body',
  idempotencyField: 'swipeId',
  body: z.strictObject({
    swipeId: SwipeId,
    targetId: PublicUserId,
    direction: z.enum(['like', 'pass']),
    likedItem: LikedItemPick.optional().describe(
      'Phase 33 (`likes.target.v1`): a like can point at one photo (its place on the card the ' +
        'caller was shown) or one prompt answer. Only with `like`. FEATURE_DISABLED while the ' +
        'flag is off; a photo or prompt that is not on the card is ignored (the like still counts).',
    ),
  }),
  response: {
    status: 200,
    schema: z.strictObject({ matched: z.boolean(), matchId: MatchId.nullable() }),
  },
  errors: ['NOT_SERVED', 'BLOCKED', 'PROFILE_INCOMPLETE', 'FEATURE_DISABLED'],
});

/** Phase 33 (`swipe.undo.v1`): take back the last pass, within 10 seconds. Never a like. */
export const undoPass = defineEndpoint({
  id: 'undoPass',
  module: 'matching',
  method: 'POST',
  path: '/v1/swipes/undo',
  auth: 'user',
  summary: 'Take back your last pass (10 seconds). A like can never be taken back.',
  description:
    '`undone: false` when the last pass was for someone else, is too old, or there is none. ' +
    'FEATURE_DISABLED while `swipe.undo.v1` is off.',
  body: z.strictObject({ targetId: PublicUserId }),
  response: { status: 200, schema: z.strictObject({ undone: z.boolean() }) },
  errors: ['FEATURE_DISABLED'],
});

/** A match in the caller's match list. */
export const MatchSummary = z.strictObject({
  matchId: MatchId,
  conversationId: ConversationId.nullable().describe('Null until the conversation is opened.'),
  user: ProfileCard,
  createdAt: Timestamp,
  likedItem: LikedItem.optional().describe(
    'Phase 33 (`likes.target.v1`): the photo (one of yours, by id) or prompt answer they liked. ' +
      'Only after the match, only while the flag is on.',
  ),
});

export const listMatches = defineEndpoint({
  id: 'listMatches',
  module: 'matching',
  method: 'GET',
  path: '/v1/matches',
  auth: 'user',
  summary: 'List the caller’s active matches, newest first.',
  query: PageQuery,
  response: { status: 200, schema: page(MatchSummary) },
});

export const unmatch = defineEndpoint({
  id: 'unmatch',
  module: 'matching',
  method: 'POST',
  path: '/v1/matches/{id}/unmatch',
  auth: 'user',
  summary: 'Unmatch permanently; the conversation closes for both users.',
  description: 'Idempotent on the match id: unmatching twice returns the original result.',
  idempotency: 'path',
  idempotencyField: 'id',
  params: z.strictObject({ id: MatchId }),
  body: EmptyBody,
  response: { status: 200, schema: z.strictObject({ matchId: MatchId, unmatchedAt: Timestamp }) },
  errors: ['NOT_FOUND', 'NOT_MATCHED'],
});

export const getLikesCount = defineEndpoint({
  id: 'getLikesCount',
  module: 'matching',
  method: 'GET',
  path: '/v1/me/likes/count',
  auth: 'user',
  summary: 'How many people liked you and are still waiting for your swipe.',
  description:
    'A count only: who liked you is never returned. Blocked users are not counted. A pass made ' +
    'in the last few seconds may still be counted until it is written.',
  response: { status: 200, schema: z.strictObject({ count: z.int().min(0) }) },
});

export const matchingEndpoints = [swipe, listMatches, unmatch, getLikesCount, undoPass];
