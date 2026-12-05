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

export const chatEvents = [messageCreated, messageFlagged, conversationMilestone];
