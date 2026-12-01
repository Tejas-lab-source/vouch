// @ts-check
import {
  createClubAccessUpload,
  createClubPost,
  createClubPostUpload,
  deleteClubPost,
  getFeed,
  getFeedPost,
  listClubPosts,
  listMutedClubs,
  listSavedEvents,
  markInterested,
  muteClub,
  unmarkInterested,
  unmuteClub,
  listMyClubPosts,
  updateClubPost,
  getClub,
  getMyClubAccess,
  listClubs,
  renewClubAccess,
  requestClubAccess,
} from '@vouch/contracts';
import { contractRoute } from '../../../../platform/routes.js';
import { clientIpOf } from '../../../../platform/client-ip.js';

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
 * The clubs module's user routes (Phase 15B). Every handler checks the club feed flag and the
 * account itself.
 * @param {any} handlers
 */
export function clubsRoutes(handlers) {
  /** @param {import('fastify').FastifyInstance} app */
  return async (app) => {
    app.route(
      contractRoute(listClubs, async (request) =>
        handlers.listClubs(request.query, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(getClub, async (request) =>
        handlers.getClub(request.params, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(createClubAccessUpload, async (request, reply) => {
        reply.code(201);
        return handlers.createClubAccessUpload(request.body, contextOf(request));
      }),
    );
    app.route(
      contractRoute(requestClubAccess, async (request, reply) => {
        reply.code(201);
        return handlers.requestClubAccess(request.body, contextOf(request));
      }),
    );
    app.route(
      contractRoute(renewClubAccess, async (request, reply) => {
        reply.code(201);
        return handlers.renewClubAccess(request.body, contextOf(request));
      }),
    );
    app.route(
      contractRoute(getMyClubAccess, async (request) =>
        handlers.getMyClubAccess({}, contextOf(request)),
      ),
    );
    // Stage 2: posting (ADR 0044)
    app.route(
      contractRoute(createClubPostUpload, async (request, reply) => {
        reply.code(201);
        return handlers.createClubPostUpload(
          { .../** @type {any} */ (request.params), .../** @type {any} */ (request.body) },
          contextOf(request),
        );
      }),
    );
    app.route(
      contractRoute(createClubPost, async (request, reply) => {
        reply.code(201);
        return handlers.createClubPost(
          { .../** @type {any} */ (request.params), .../** @type {any} */ (request.body) },
          contextOf(request),
        );
      }),
    );
    app.route(
      contractRoute(updateClubPost, async (request) =>
        handlers.updateClubPost(
          { .../** @type {any} */ (request.params), .../** @type {any} */ (request.body) },
          contextOf(request),
        ),
      ),
    );
    app.route(
      contractRoute(deleteClubPost, async (request) =>
        handlers.deleteClubPost(request.params, contextOf(request)),
      ),
    );
    // Stage 3: the feed (ADR 0045)
    app.route(
      contractRoute(getFeed, async (request) =>
        handlers.getFeed(request.query, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(getFeedPost, async (request) =>
        handlers.getFeedPost(request.params, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(listClubPosts, async (request) =>
        handlers.listClubPosts(
          { .../** @type {any} */ (request.params), .../** @type {any} */ (request.query) },
          contextOf(request),
        ),
      ),
    );
    for (const [endpoint, handler] of /** @type {const} */ ([
      [markInterested, handlers.markInterested],
      [unmarkInterested, handlers.unmarkInterested],
      [muteClub, handlers.muteClub],
      [unmuteClub, handlers.unmuteClub],
    ])) {
      app.route(
        contractRoute(endpoint, async (request) => handler(request.params, contextOf(request))),
      );
    }
    app.route(
      contractRoute(listSavedEvents, async (request) =>
        handlers.listSavedEvents(request.query, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(listMutedClubs, async (request) =>
        handlers.listMutedClubs(request.query, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(listMyClubPosts, async (request) =>
        handlers.listMyClubPosts(request.query, contextOf(request)),
      ),
    );
  };
}
