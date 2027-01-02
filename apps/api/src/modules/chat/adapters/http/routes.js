// @ts-check
import {
  answerMeet,
  askMeet,
  cancelMeet,
  getMeet,
  setMeetStatus,
  acceptGame,
  actInGame,
  declineGame,
  endGame,
  exportConversation,
  getConversationGame,
  getConversationGameCatalog,
  getGameSettings,
  inviteToGame,
  putGameSettings,
  skipGame,
  getChatSettings,
  listConversations,
  listMessages,
  putChatSettings,
} from '@vouch/contracts';
import { clientIpOf } from '../../../../platform/client-ip.js';
import { contractRoute } from '../../../../platform/routes.js';

/**
 * HTTP adapter for chat.
 * @param {Record<string, any>} handlers
 */
export function chatRoutes(handlers) {
  /** @param {any} request */
  const ctx = (request) => ({ actor: request.user ?? null, ip: clientIpOf(request) });
  /** @param {import('fastify').FastifyInstance} app */
  return async (app) => {
    app.route(
      contractRoute(getChatSettings, async (request) => handlers.getChatSettings({}, ctx(request))),
    );
    app.route(
      contractRoute(putChatSettings, async (request) =>
        handlers.putChatSettings(request.body, ctx(request)),
      ),
    );
    app.route(
      contractRoute(listConversations, async (request) =>
        handlers.listConversations(request.query, ctx(request)),
      ),
    );
    app.route(
      contractRoute(listMessages, async (request) =>
        handlers.listMessages(
          { .../** @type {object} */ (request.query), .../** @type {object} */ (request.params) },
          ctx(request),
        ),
      ),
    );
    // Phase 22: REST fallbacks of the game socket events, and the game settings.
    const withId = (/** @type {any} */ request, /** @type {object} */ extra = {}) => ({
      .../** @type {object} */ (request.params),
      ...extra,
    });
    // Phase 34 (Meet here, flag meet_here.v1). No location in any request or answer.
    app.route(contractRoute(getMeet, async (r) => handlers.getMeet(r.params, ctx(r))));
    app.route(
      contractRoute(askMeet, async (r) =>
        handlers.askMeet(withId(r, /** @type {object} */ (r.body)), ctx(r)),
      ),
    );
    app.route(
      contractRoute(answerMeet, async (r) =>
        handlers.answerMeet(withId(r, /** @type {object} */ (r.body)), ctx(r)),
      ),
    );
    app.route(
      contractRoute(setMeetStatus, async (r) =>
        handlers.setMeetStatus(withId(r, /** @type {object} */ (r.body)), ctx(r)),
      ),
    );
    app.route(contractRoute(cancelMeet, async (r) => handlers.cancelMeet(r.params, ctx(r))));
    app.route(
      contractRoute(getConversationGame, async (request) =>
        handlers.getGame(request.params, ctx(request)),
      ),
    );
    app.route(
      contractRoute(getConversationGameCatalog, async (request) =>
        handlers.getCatalog(request.params, ctx(request)),
      ),
    );
    app.route(
      contractRoute(inviteToGame, async (request) =>
        handlers.invite(withId(request, /** @type {object} */ (request.body)), ctx(request)),
      ),
    );
    app.route(
      contractRoute(acceptGame, async (request) => handlers.accept(withId(request), ctx(request))),
    );
    app.route(
      contractRoute(declineGame, async (request) =>
        handlers.decline(withId(request), ctx(request)),
      ),
    );
    app.route(
      contractRoute(skipGame, async (request) => handlers.skipGame(withId(request), ctx(request))),
    );
    app.route(
      contractRoute(endGame, async (request) => handlers.endGame(withId(request), ctx(request))),
    );
    app.route(
      contractRoute(actInGame, async (request) =>
        handlers.actInGame(withId(request, { action: request.body }), ctx(request)),
      ),
    );
    app.route(
      contractRoute(getGameSettings, async (request) => handlers.getGameSettings({}, ctx(request))),
    );
    app.route(
      contractRoute(putGameSettings, async (request) =>
        handlers.putGameSettings(request.body, ctx(request)),
      ),
    );
    app.route(
      contractRoute(exportConversation, async (request) =>
        handlers.exportConversation(request.params, ctx(request)),
      ),
    );
  };
}
