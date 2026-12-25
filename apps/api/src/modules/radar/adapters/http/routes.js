// @ts-check
import {
  createPrivateZone,
  disableRadarPresence,
  enableRadarPresence,
  getRadarPresence,
  getRadarMap,
  searchRadar,
  deletePrivateZone,
  getRadarNearby,
  getRadarSession,
  getRadarSettings,
  listPrivateZones,
  waveAtRadarCard,
  swipeRadar,
  listRadarLikes,
  putRadarSettings,
  sendRadarPosition,
  startRadarSession,
  stopRadarSession,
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
 * The radar module's user routes (Phase 18). Handlers check the `radar.v1` flag and the account.
 * The two position routes pass the body straight to a handler that snaps it to a grid cell.
 * @param {any} handlers
 */
export function radarRoutes(handlers) {
  /** @param {import('fastify').FastifyInstance} app */
  return async (app) => {
    app.route(
      contractRoute(searchRadar, async (request) => handlers.search({}, contextOf(request))),
    );
    app.route(
      contractRoute(getRadarMap, async (request) => handlers.getMap({}, contextOf(request))),
    );
    app.route(
      contractRoute(getRadarPresence, async (request) =>
        handlers.getPresence({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(enableRadarPresence, async (request) =>
        handlers.enablePresence({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(disableRadarPresence, async (request) =>
        handlers.disablePresence({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(getRadarSession, async (request) =>
        handlers.getSession({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(getRadarNearby, async (request) => handlers.getNearby({}, contextOf(request))),
    );
    app.route(
      contractRoute(waveAtRadarCard, async (request) =>
        handlers.wave(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(swipeRadar, async (request) =>
        handlers.swipe(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(listRadarLikes, async (request) =>
        handlers.listLikes(request.query, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(startRadarSession, async (request) =>
        handlers.startSession(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(stopRadarSession, async (request) =>
        handlers.stopSession({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(sendRadarPosition, async (request) =>
        handlers.sendPosition(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(getRadarSettings, async (request) =>
        handlers.getSettings({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(putRadarSettings, async (request) =>
        handlers.putSettings(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(listPrivateZones, async (request) =>
        handlers.listZones({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(createPrivateZone, async (request) =>
        handlers.putZone(
          { .../** @type {any} */ (request).params, .../** @type {any} */ (request).body },
          contextOf(request),
        ),
      ),
    );
    app.route(
      contractRoute(deletePrivateZone, async (request) =>
        handlers.deleteZone(request.params, contextOf(request)),
      ),
    );
  };
}
