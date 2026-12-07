// @ts-check
import { createPublicIds } from './views.js';

/**
 * Consumers (inbox transaction as `vouch_chat`; socket events go out after commit).
 * @param {import('../ports.js').ChatDeps & {
 *   openConversation: (matchId: string) => Promise<import('../ports.js').ConversationRecord | null>,
 *   closeConversation: (stores: import('../ports.js').ChatStores, id: string, afterCommit: (fn: () => unknown) => void, emit?: (e: any, p: unknown) => Promise<unknown>) => Promise<boolean>,
 * }} deps
 */
export function makeChatConsumers(deps) {
  const { identity, profiles, sockets, openConversation, closeConversation, newId } = deps;
  const publicIdsOf = createPublicIds(identity);

  /** @typedef {{ stores: import('../ports.js').ChatStores, afterCommit: (fn: () => unknown) => void, emit: (e: any, p: unknown) => Promise<unknown> }} Scope */

  return {
    /**
     * `match.created.v1`: open the conversation, then tell both users (`match.new`, each with
     * the other's card; a user whose card cannot be shown is not announced to the other).
     * @param {{ matchId: string, userLow: string, userHigh: string }} payload
     * @param {Scope} scope
     */
    async onMatchCreated({ matchId, userLow, userHigh }, scope) {
      const conversation = await openConversation(matchId);
      // Each person gets the card THEY may see: a match is a full view for both (ADR 0083).
      const [forLow, forHigh] = await Promise.all([
        profiles.getCardsFor(userLow, [userHigh]),
        profiles.getCardsFor(userHigh, [userLow]),
      ]);
      const ids = await publicIdsOf([userLow, userHigh]);
      const cardOf = (/** @type {string} */ id) =>
        (id === userHigh ? forLow : forHigh).find(
          (/** @type {any} */ c) => c.userId === ids.get(id),
        );
      scope.afterCommit(() => {
        for (const [me, other] of [
          [userLow, userHigh],
          [userHigh, userLow],
        ]) {
          const user = cardOf(other);
          if (user) {
            sockets.emitToUser(me, 'match.new', {
              matchId,
              conversationId: conversation?.id ?? null,
              user,
            });
          }
        }
      });
    },

    /** `match.unmatched.v1`: close (the notices depend on why; see `domain/closing.js`). */
    onMatchUnmatched: async (
      /** @type {{ matchId: string }} */ { matchId },
      /** @type {Scope} */ scope,
    ) => void (await closeConversation(scope.stores, matchId, scope.afterCommit, scope.emit)),

    /**
     * `user.blocked.v1`: close the pair's conversation at once (matching's unmatch event may
     * come later; whichever is first notifies).
     * @param {{ blockerId: string, blockedId: string }} payload
     * @param {Scope} scope
     */
    async onUserBlocked({ blockerId, blockedId }, scope) {
      for (const c of await scope.stores.conversations.openForUser(blockerId)) {
        if (c.userLow === blockedId || c.userHigh === blockedId) {
          await closeConversation(scope.stores, c.id, scope.afterCommit, scope.emit);
        }
      }
    },

    /**
     * `user.deleted.v1`: close every conversation of the user (the other person is told
     * `deleted`), then erase the user's messages, read cursors and chat settings.
     * @param {{ userId: string }} payload
     * @param {Scope} scope
     */
    async onUserDeleted({ userId }, scope) {
      for (const c of await scope.stores.conversations.openForUser(userId)) {
        await closeConversation(scope.stores, c.id, scope.afterCommit, scope.emit);
      }
      await scope.stores.messages.removeBySender(userId);
      // Phase 22: the games they were in (and the hidden state in them), their settings, their nudges.
      await scope.stores.games.removeForUser(userId);
      await scope.stores.gameSettings.remove(userId);
      await scope.stores.gameNudges.removeForUser(userId);
      await scope.stores.cursors.removeForUser(userId);
      await scope.stores.settings.remove(userId);
      // The deleted member's id becomes a random tombstone, as matching does for the match
      // (Phase 14): the other person keeps the closed conversation and their own messages,
      // with nothing left that points at the deleted account.
      for (const c of await scope.stores.conversations.allForUser(userId)) {
        const other = c.userLow === userId ? c.userHigh : c.userLow;
        const [low, high] = [other, newId()].sort();
        await scope.stores.conversations.replaceMembers(c.id, low, high);
      }
    },

    /**
     * `report.content_disabled.v1` (Phase 15A, "disable first"): reported messages stop being
     * served at once, and come back if a moderator restores them.
     * @param {{ conversationId: string, seqs: number[], disabled: boolean, at: string }} payload
     * @param {Scope} scope
     */
    async onContentDisabled({ conversationId, seqs, disabled, at }, scope) {
      await /** @type {any} */ (scope.stores.messages).setDisabled(
        conversationId,
        seqs,
        disabled ? new Date(at) : null,
      );
    },
  };
}
