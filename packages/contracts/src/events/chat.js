// @ts-check
import { z } from 'zod';
import { MessageKind } from '../common/codes.js';
import { Seq, Timestamp, Uuidv7 } from '../common/ids.js';
import { defineEvent } from './envelope.js';

export const messageCreated = defineEvent({
  name: 'message.created.v1',
  producer: 'chat',
  description:
    'A message was stored for an offline recipient, so notifications can push. Never carries ' +
    'the message body.',
  payload: z.strictObject({
    conversationId: Uuidv7,
    seq: Seq,
    senderId: Uuidv7,
    recipientId: Uuidv7,
    kind: MessageKind,
    createdAt: Timestamp,
  }),
});

export const messageFlagged = defineEvent({
  name: 'message.flagged.v1',
  producer: 'chat',
  description:
    'Phase 15A (ADR 0034): a message matched a versioned chat-scanning rule. Carries that ' +
    'message and the 5 before it in the conversation (evidence for the moderator), never more.',
  payload: z.strictObject({
    conversationId: Uuidv7,
    seq: Seq,
    senderId: Uuidv7,
    recipientId: Uuidv7,
    ruleId: z.string().regex(/^[a-z][a-z_]{1,39}$/),
    ruleVersion: z.int().min(1),
    severity: z.enum(['review', 'priority']),
    context: z
      .array(
        z.strictObject({
          seq: Seq,
          senderId: Uuidv7,
          body: z.string().max(4000),
          createdAt: Timestamp,
        }),
      )
      .min(1)
      .max(6),
    flaggedAt: Timestamp,
  }),
});

export const conversationMilestone = defineEvent({
  name: 'conversation.milestone.v1',
  producer: 'chat',
  description:
    'Phase 16 (ADR 0054): a conversation reached a milestone, once each: both people have ' +
    'written, or ten messages in all. Counts only; never message text.',
  payload: z.strictObject({
    conversationId: Uuidv7,
    userA: Uuidv7,
    userB: Uuidv7,
    milestone: z.enum(['both_replied', 'ten_messages']),
    at: Timestamp,
  }),
});

export const gameStarted = defineEvent({
  name: 'chat.game_started.v1',
  producer: 'chat',
  description: 'Phase 22: a game began (the invite was accepted). Ids and the game name only.',
  payload: z.strictObject({
    gameId: Uuidv7,
    conversationId: Uuidv7,
    game: z.string().regex(/^[a-z_]{3,30}$/),
    intensity: z.enum(['chill', 'flirty']),
    deck: z.enum(['general', 'campus']),
    userA: Uuidv7,
    userB: Uuidv7,
    at: Timestamp,
  }),
});

export const gameEnded = defineEvent({
  name: 'chat.game_ended.v1',
  producer: 'chat',
  description:
    'Phase 22: a game ended. Ids, counts and how it ended; never any answer or message text.',
  payload: z.strictObject({
    gameId: Uuidv7,
    conversationId: Uuidv7,
    game: z.string().regex(/^[a-z_]{3,30}$/),
    reason: z.enum(['completed', 'ended', 'closed', 'expired', 'declined']),
    rounds: z.int().min(0),
    at: Timestamp,
  }),
});

export const gameNudge = defineEvent({
  name: 'chat.game_nudge.v1',
  producer: 'chat',
  description:
    'Phase 22 (behind `chat.games.nudges`): one suggestion card was posted in a quiet ' +
    'conversation; notifications may send one push, subject to the person’s preferences and ' +
    'quiet hours. Ids only.',
  payload: z.strictObject({
    conversationId: Uuidv7,
    recipientId: Uuidv7,
    kind: z.enum(['new_match', 'inactive']),
    at: Timestamp,
  }),
});

export const chatEvents = [
  messageCreated,
  messageFlagged,
  conversationMilestone,
  gameStarted,
  gameEnded,
  gameNudge,
];
