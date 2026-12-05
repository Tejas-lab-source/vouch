// @ts-check
import {
  conversationMilestone,
  messageCreated,
  messageFlagged,
  ServiceError,
} from '@vouch/contracts';
import { scanMessage } from '../domain/scan-rules.js';
import { MESSAGE_FILTERS } from './filters.js';
import { messageView, otherMember } from './views.js';

const MINUTE_MS = 60_000;

/**
 * `message.send` (ADR 0017). Checks (blocks are judged by the `chat.blockCheck` filter step),
 * then one transaction under the conversation row lock: a
 * repeated `clientMsgId` returns the original message without using a seq; otherwise the next
 * gapless seq is taken and the message inserted. The ack and the live `message.new` happen only
 * after commit; a recipient who misses the live event gets the message through `sync`.
 * @param {import('../ports.js').ChatDeps & {
 *   memberConversation: (id: string, userId: string) => Promise<import('../ports.js').ConversationRecord>,
 *   publicIdsOf: (ids: readonly string[]) => Promise<Map<string, string>>,
 * }} deps
 */
export function makeSend(deps) {
  const { uow, presence, sockets, rateLimiter, pipelines, settings, clock } = deps;
  const { memberConversation, publicIdsOf } = deps;

  /**
   * @param {{ conversationId: string, clientMsgId: string, kind: 'text', body: string }} input
   * @param {{ actor: { userId: string } | null }} ctx
   */
  async function send(input, ctx) {
    const me = /** @type {string} */ (ctx.actor?.userId);
    // Independent lookups run concurrently (Phase 14: fewer sequential round trips per send).
    // Both are awaited, and the rate limit is reported first, as before.
    const [limited, member] = await Promise.allSettled([
      rateLimiter.hit([
        { key: `chat:messages:${me}`, max: settings.messagesPerMinute, windowMs: MINUTE_MS },
      ]),
      memberConversation(input.conversationId, me),
    ]);
    if (limited.status === 'rejected') throw limited.reason;
    if (member.status === 'rejected') throw member.reason;
    const conversation = member.value;
    const recipient = otherMember(conversation, me);
    if (conversation.closedAt) throw new ServiceError('CONVERSATION_CLOSED');

    const online = presence.isOnline(recipient);
    online.catch(() => {}); // awaited below; a refusal must not leave it unhandled
    const verdicts = await pipelines.collect(MESSAGE_FILTERS, {
      conversationId: conversation.id,
      senderId: me,
      recipientId: recipient,
      kind: input.kind,
      body: input.body,
    });
    if (verdicts.length === 0) throw new Error(`${MESSAGE_FILTERS} returned no verdict`);
    const refusal = verdicts.map((v) => v.value).find((v) => v.allow === false);
    if (refusal) {
      throw new ServiceError(refusal.code, refusal.reason ? { message: refusal.reason } : {});
    }

    const recipientOnline = await online;
    const { message, created } = await uow.run(async ({ stores, emit }) => {
      const locked = await stores.conversations.findForUpdate(conversation.id);
      if (!locked || locked.closedAt) throw new ServiceError('CONVERSATION_CLOSED');
      const duplicate = await stores.messages.byClientId(conversation.id, input.clientMsgId);
      if (duplicate) return { message: duplicate, created: false };
      const { seq, milestones } = await stores.conversations.recordSend(
        conversation.id,
        me === conversation.userLow,
      );
      /** @type {import('../ports.js').MessageRecord} */
      const record = {
        conversationId: conversation.id,
        seq,
        senderId: me,
        clientMsgId: input.clientMsgId,
        kind: input.kind,
        body: input.body,
        createdAt: clock.now(),
      };
      await stores.messages.insert(record);
      // Phase 16 (ADR 0054): "both replied" and "ten messages", once each, as counts only.
      for (const milestone of milestones) {
        await emit(conversationMilestone, {
          conversationId: conversation.id,
          userA: conversation.userLow,
          userB: conversation.userHigh,
          milestone,
          at: record.createdAt.toISOString(),
        });
      }
      // Phase 15A (ADR 0034): a rule match sends this message and the 5 before it to the
      // moderators. The message itself is never blocked or changed.
      const matches =
        input.kind === 'text' && deps.settings.chatScan !== false ? scanMessage(input.body) : [];
      if (matches.length > 0) {
        const before = await stores.messages.before(conversation.id, seq, 5, {
          includeDisabled: true,
        });
        const context = [...before, record].map((m) => ({
          seq: m.seq,
          senderId: m.senderId,
          body: String(m.body ?? '').slice(0, 4000),
          createdAt: m.createdAt.toISOString(),
        }));
        for (const rule of matches) {
          await emit(messageFlagged, {
            conversationId: conversation.id,
            seq,
            senderId: me,
            recipientId: recipient,
            ruleId: rule.id,
            ruleVersion: rule.version,
            severity: rule.severity,
            context,
            flaggedAt: record.createdAt.toISOString(),
          });
        }
      }
      if (!recipientOnline) {
        await emit(messageCreated, {
          conversationId: conversation.id,
          seq,
          senderId: me,
          recipientId: recipient,
          kind: input.kind,
          createdAt: record.createdAt.toISOString(),
        });
      }
      return { message: record, created: true };
    });

    if (created) {
      const ids = await publicIdsOf([me, recipient]);
      const payload = messageView(message, ids);
      // Both members' rooms: the recipient, and the sender's other devices.
      sockets.emitToUser(recipient, 'message.new', payload);
      sockets.emitToUser(me, 'message.new', payload);
    }
    return {
      clientMsgId: message.clientMsgId,
      seq: message.seq,
      createdAt: message.createdAt.toISOString(),
    };
  }

  return { send };
}
