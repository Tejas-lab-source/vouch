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
  likePost,
  unlikePost,
  savePost,
  unsavePost,
  followClub,
  unfollowClub,
  listFollowedClubs,
  getFeedV2,
  getFeedHighlights,
  listClubDirectory,
  getClubTeam,
  setClubNotify,
  pinClubPost,
  unpinClubPost,
  updateClubPage,
  createClubPageUpload,
  listClubMembers,
  createClubInvite,
  revokeClubInvite,
  redeemClubInvite,
  removeClubMember,
  renewClubMember,
  nominateClubSuccessor,
  cancelClubHandover,
  listClubEvents,
  createClubEvent,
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
      // Phase 25 (ADRs 0123, 0124, 0128)
      [likePost, handlers.likePost],
      [unlikePost, handlers.unlikePost],
      [savePost, handlers.savePost],
      [unsavePost, handlers.unsavePost],
      [followClub, handlers.followClub],
      [unfollowClub, handlers.unfollowClub],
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
      contractRoute(listFollowedClubs, async (request) =>
        handlers.listFollowedClubs(request.query, contextOf(request)),
      ),
    );
    // Phase 25 (ADRs 0122, 0125): the unified feed and highlights.
    app.route(
      contractRoute(getFeedV2, async (request) =>
        handlers.getFeedV2(request.query, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(getFeedHighlights, async (request) =>
        handlers.getFeedHighlights({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(listMyClubPosts, async (request) =>
        handlers.listMyClubPosts(request.query, contextOf(request)),
      ),
    );
    // Phase 26 (stage D): directory, team, notifications, club pins, page details, members.
    /** @param {any} request */
    const all = (request) => ({
      .../** @type {any} */ (request.params ?? {}),
      .../** @type {any} */ (request.query ?? {}),
      .../** @type {any} */ (request.body ?? {}),
    });
    for (const [endpoint, handler] of /** @type {const} */ ([
      [listClubDirectory, handlers.listClubDirectory],
      [getClubTeam, handlers.getClubTeam],
      [setClubNotify, handlers.setClubNotify],
      [pinClubPost, handlers.pinClubPost],
      [unpinClubPost, handlers.unpinClubPost],
      [updateClubPage, handlers.updateClubPage],
      // Phase 26 follow-up: the club's logo and cover (club admins).
      [createClubPageUpload, handlers.createClubPageUpload],
      [listClubMembers, handlers.listClubMembers],
      [createClubInvite, handlers.createClubInvite],
      [revokeClubInvite, handlers.revokeClubInvite],
      [redeemClubInvite, handlers.redeemClubInvite],
      [removeClubMember, handlers.removeClubMember],
      [renewClubMember, handlers.renewClubMember],
      // Phase 26 (stage E): handover and the club's events.
      [nominateClubSuccessor, handlers.nominateClubSuccessor],
      [cancelClubHandover, handlers.cancelClubHandover],
      [listClubEvents, handlers.listClubEvents],
      [createClubEvent, handlers.createClubEvent],
    ])) {
      app.route(
        contractRoute(endpoint, async (request, reply) => {
          if (endpoint.response.status === 201) reply.code(201);
          return handler(all(request), contextOf(request));
        }),
      );
    }
  };
}
