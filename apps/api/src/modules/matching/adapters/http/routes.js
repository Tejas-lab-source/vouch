// @ts-check
import {
  dismissFreeNowWave,
  endFreeNow,
  getFreeNow,
  getFreeNowIntro,
  getLikesCount,
  listMatches,
  startFreeNow,
  swipe,
  undoPass,
  unmatch,
  waveBackFreeNow,
  waveFreeNow,
} from '@vouch/contracts';
import { clientIpOf } from '../../../../platform/client-ip.js';
import { contractRoute } from '../../../../platform/routes.js';

/**
 * @param {any} request
 * @param {string} [idempotencyKey]
 * @returns {import('../../../../platform/use-case.js').CallContext}
 */
const contextOf = (request, idempotencyKey) => ({
  actor: request.user ?? null,
  idempotencyKey,
  ip: clientIpOf(request),
});

/**
 * HTTP adapter for matching.
 * @param {{ swipe: any, listMatches: any, unmatch: any, getLikesCount: any, undoPass: any, freeNowView: any, freeNowStart: any, freeNowEnd: any, freeNowWave: any, freeNowWaveBack: any, freeNowDismiss: any, freeNowIntro: any }} handlers
 */
export function matchingRoutes(handlers) {
  /** @param {import('fastify').FastifyInstance} app */
  return async (app) => {
    app.route(
      contractRoute(swipe, async (request) => {
        const body = /** @type {{ swipeId: string }} */ (request.body);
        // The contract makes `swipeId` the idempotency key (`idempotency: 'body'`).
        return handlers.swipe(request.body, contextOf(request, body.swipeId));
      }),
    );
    app.route(
      contractRoute(undoPass, async (request) =>
        handlers.undoPass(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(listMatches, async (request) =>
        handlers.listMatches(request.query, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(unmatch, async (request) =>
        handlers.unmatch(request.params, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(getLikesCount, async (request) =>
        handlers.getLikesCount({}, contextOf(request)),
      ),
    );
    // Phase 34 (Free now, flag free_now.v1). No location in any request or answer.
    app.route(
      contractRoute(getFreeNow, async (request) => handlers.freeNowView({}, contextOf(request))),
    );
    app.route(
      contractRoute(startFreeNow, async (request) =>
        handlers.freeNowStart(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(endFreeNow, async (request) => handlers.freeNowEnd({}, contextOf(request))),
    );
    app.route(
      contractRoute(waveFreeNow, async (request) => {
        const key = request.headers['idempotency-key'];
        return handlers.freeNowWave(
          request.body,
          contextOf(request, typeof key === 'string' ? key : undefined),
        );
      }),
    );
    app.route(
      contractRoute(waveBackFreeNow, async (request) =>
        handlers.freeNowWaveBack(request.params, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(dismissFreeNowWave, async (request) =>
        handlers.freeNowDismiss(request.params, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(getFreeNowIntro, async (request) =>
        handlers.freeNowIntro(request.params, contextOf(request)),
      ),
    );
  };
}
