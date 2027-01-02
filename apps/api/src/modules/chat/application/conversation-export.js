// @ts-check
import { ServiceError } from '@vouch/contracts';

const MAX_MESSAGES = 20_000;

/** A game card as one readable line for the evidence export. @param {string} body */
function gameLine(body) {
  try {
    const card = JSON.parse(body);
    const text = [card.t, card.e, card.secret, ...(Array.isArray(card.st) ? card.st : [])]
      .filter((x) => typeof x === 'string')
      .join(' | ');
    return `[game ${card.g ?? ''}: ${card.c ?? ''}]${text ? ` ${text}` : ''}`.slice(0, 4000);
  } catch {
    return '[game]';
  }
}
/** Phase 34: a meeting-plan card as one line (the public place only). @param {string} body */
function meetLine(body) {
  try {
    const card = JSON.parse(body);
    const place = typeof card.p === 'string' ? ` ${card.p}` : '';
    return `[meet: ${card.c ?? ''}]${place}`.slice(0, 400);
  } catch {
    return '[meet]';
  }
}
const PAGE = 1000;

/**
 * "Download this conversation" (Phase 15A, victim help): a member can keep their own
 * conversation as evidence, also after it was closed by an unmatch, block or ban. Messages
 * disabled by moderation are left out. Nothing about the other person beyond their first name.
 * @param {import('../ports.js').ChatDeps} deps
 */
export function makeConversationExport({ useCase, read, profiles, clock }) {
  return useCase(
    'chat.exportConversation',
    /** @param {{ id: string }} input */
    async (input, ctx) => {
      const me = /** @type {string} */ (ctx.actor?.userId);
      const conversation = await read((stores) => stores.conversations.find(input.id));
      if (!conversation) throw new ServiceError('NOT_FOUND');
      if (conversation.userLow !== me && conversation.userHigh !== me) {
        throw new ServiceError('NOT_A_MEMBER');
      }
      const other = conversation.userLow === me ? conversation.userHigh : conversation.userLow;
      /** @type {import('../ports.js').MessageRecord[]} */
      const all = [];
      let after = 0;
      while (all.length < MAX_MESSAGES) {
        const page = await read((stores) => stores.messages.after(conversation.id, after, PAGE));
        all.push(...page);
        if (page.length < PAGE) break;
        after = /** @type {number} */ (page.at(-1)?.seq);
      }
      const [card] = await profiles.getCardsFor(me, [other]);
      return {
        conversationId: conversation.id,
        exportedAt: clock.now().toISOString(),
        otherName: /** @type {any} */ (card)?.name ?? null,
        messages: all.slice(0, MAX_MESSAGES).map((m) => ({
          seq: m.seq,
          from: /** @type {'me' | 'them'} */ (m.senderId === me ? 'me' : 'them'),
          body:
            m.kind === 'game'
              ? gameLine(m.body)
              : m.kind === 'meet'
                ? meetLine(m.body)
                : String(m.body ?? ''),
          createdAt: m.createdAt.toISOString(),
        })),
      };
    },
  );
}
