// @ts-check
import {
  createGossipPost,
  deleteGossipPost,
  deleteGossipReaction,
  getGossipSettings,
  getGossipSupport,
  listGossip,
  listGossipNicknames,
  listMyGossipPosts,
  precheckGossip,
  putGossipReaction,
  putGossipSettings,
  reportGossipPost,
} from '@vouch/contracts';
import { clientIpOf } from '../../../../platform/client-ip.js';
import { contractRoute } from '../../../../platform/routes.js';

/** @param {any} request @returns {import('../../../../platform/use-case.js').CallContext} */
function contextOf(request) {
  const key = request.headers['idempotency-key'];
  return {
    actor: request.user ?? null,
    idempotencyKey: typeof key === 'string' ? key : undefined,
    ip: clientIpOf(request),
  };
}

/**
 * The gossip module's user routes (Phase 19). Request logs, validation details and Sentry
 * breadcrumbs for `/v1/gossip` and `/v1/me/gossip*` are suppressed by `platform/radar-privacy.js`
 * (post text and ids never reach a log). Handlers check the flag, the account and restrictions.
 * @param {any} handlers
 */
export function gossipRoutes(handlers) {
  /** @param {import('fastify').FastifyInstance} app */
  return async (app) => {
    app.route(
      contractRoute(listGossip, async (request) =>
        handlers.listGossip(request.query, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(createGossipPost, async (request) =>
        handlers.createPost(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(deleteGossipPost, async (request) =>
        handlers.deletePost(request.params, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(listMyGossipPosts, async (request) =>
        handlers.listMine(request.query, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(putGossipReaction, async (request) =>
        handlers.putReaction(
          { .../** @type {any} */ (request).params, .../** @type {any} */ (request).body },
          contextOf(request),
        ),
      ),
    );
    app.route(
      contractRoute(deleteGossipReaction, async (request) =>
        handlers.deleteReaction(request.params, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(reportGossipPost, async (request) =>
        handlers.reportPost(
          { .../** @type {any} */ (request).params, .../** @type {any} */ (request).body },
          contextOf(request),
        ),
      ),
    );
    app.route(
      contractRoute(listGossipNicknames, async (request) =>
        handlers.nicknames({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(precheckGossip, async (request) =>
        handlers.precheck(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(getGossipSupport, async (request) =>
        handlers.getSupport({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(getGossipSettings, async (request) =>
        handlers.getSettings({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(putGossipSettings, async (request) =>
        handlers.putSettings(request.body, contextOf(request)),
      ),
    );
  };
}
