// @ts-check
import { messageFlagged } from '@vouch/contracts';
import { scanMessage } from '../domain/scan-rules.js';

/**
 * Flags free text exactly as a chat message is flagged (ADR 0034, ADR 0100): a rule match sends
 * the text and the 5 messages before it to the moderators. Nothing is blocked or changed. Used
 * for game text as well, where the text sits in a card or (a secret) is held back from the other
 * player but is still shown to the moderators.
 * @param {{
 *   stores: import('../ports.js').ChatStores,
 *   emit: (event: any, payload: unknown) => Promise<unknown>,
 *   conversationId: string, seq: number, senderId: string, recipientId: string, at: Date,
 *   texts: readonly string[],
 * }} input
 * @returns {Promise<number>} How many flags were emitted.
 */
export async function flagTexts({
  stores,
  emit,
  conversationId,
  seq,
  senderId,
  recipientId,
  at,
  texts,
}) {
  let n = 0;
  const before = await stores.messages.before(conversationId, seq, 5, { includeDisabled: true });
  for (const text of texts) {
    const matches = scanMessage(text);
    if (matches.length === 0) continue;
    const context = [
      ...before.map((m) => ({
        seq: m.seq,
        senderId: m.senderId,
        body: String(m.body ?? '').slice(0, 4000),
        createdAt: m.createdAt.toISOString(),
      })),
      { seq, senderId, body: text.slice(0, 4000), createdAt: at.toISOString() },
    ].slice(-6);
    for (const rule of matches) {
      await emit(messageFlagged, {
        conversationId,
        seq,
        senderId,
        recipientId,
        ruleId: rule.id,
        ruleVersion: rule.version,
        severity: rule.severity,
        context,
        flaggedAt: at.toISOString(),
      });
      n += 1;
    }
  }
  return n;
}

/**
 * A repeated pressure message in a game (ADR 0100): flagged for review as the rule `game_pressure`.
 * @param {{
 *   stores: import('../ports.js').ChatStores,
 *   emit: (event: any, payload: unknown) => Promise<unknown>,
 *   conversationId: string, seq: number, senderId: string, recipientId: string, at: Date, text: string,
 * }} input
 */
export async function flagPressure({
  stores,
  emit,
  conversationId,
  seq,
  senderId,
  recipientId,
  at,
  text,
}) {
  const before = await stores.messages.before(conversationId, seq, 5, { includeDisabled: true });
  const context = [
    ...before.map((m) => ({
      seq: m.seq,
      senderId: m.senderId,
      body: String(m.body ?? '').slice(0, 4000),
      createdAt: m.createdAt.toISOString(),
    })),
    { seq, senderId, body: text.slice(0, 4000), createdAt: at.toISOString() },
  ].slice(-6);
  await emit(messageFlagged, {
    conversationId,
    seq,
    senderId,
    recipientId,
    ruleId: 'game_pressure',
    ruleVersion: 1,
    severity: 'review',
    context,
    flaggedAt: at.toISOString(),
  });
}
