// @ts-check

/**
 * Chat's socket handlers (`socket.handlers`): the four client events, and presence kept by the
 * connection lifecycle.
 * @param {{
 *   send: (input: any, ctx: any) => Promise<unknown>,
 *   sync: (input: any, ctx: any) => Promise<unknown>,
 *   markRead: (input: any, ctx: any) => Promise<unknown>,
 *   markDelivered: (input: any, ctx: any) => Promise<unknown>,
 *   invite: (input: any, ctx: any) => Promise<unknown>,
 *   accept: (input: any, ctx: any) => Promise<unknown>,
 *   decline: (input: any, ctx: any) => Promise<unknown>,
 *   actInGame: (input: any, ctx: any) => Promise<unknown>,
 *   skipGame: (input: any, ctx: any) => Promise<unknown>,
 *   endGame: (input: any, ctx: any) => Promise<unknown>,
 *   presence: import('../../ports.js').Presence,
 * }} deps
 * @returns {import('../../../../platform/ws.js').SocketHandlers}
 */
export function chatSocketHandlers({
  send,
  sync,
  markRead,
  markDelivered,
  invite,
  accept,
  decline,
  actInGame,
  skipGame,
  endGame,
  presence,
}) {
  return {
    events: {
      'message.send': send,
      sync,
      'message.read': markRead,
      'message.delivered': markDelivered,
      // Phase 22 (ADR 0095): every game event is membership-checked, flag-gated and rate limited in the use case.
      'game.invite': (input, ctx) => invite({ ...input, id: input.conversationId }, ctx),
      'game.accept': accept,
      'game.decline': decline,
      'game.turn': actInGame,
      'game.answer': actInGame,
      'game.skip': skipGame,
      'game.end': endGame,
    },
    onConnect: (ctx) => presence.touch(ctx.actor.userId),
    onHeartbeat: (ctx) => presence.touch(ctx.actor.userId),
    onDisconnect: (ctx, remaining) =>
      remaining === 0 ? presence.clear(ctx.actor.userId) : undefined,
  };
}
