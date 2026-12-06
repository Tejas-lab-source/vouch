// @ts-check
import {
  getDeck,
  getPersonalisation,
  postDiscoverySignals,
  putPersonalisation,
  resetRecommendations,
} from '@vouch/contracts';
import { contractRoute } from '../../../../platform/routes.js';
import { clientIpOf } from '../../../../platform/client-ip.js';

/**
 * HTTP adapter for discovery.
 * @param {{ getDeck: import('../../../../platform/use-case.js').Handler, postSignals: import('../../../../platform/use-case.js').Handler, taste: { getPersonalisation: import('../../../../platform/use-case.js').Handler, putPersonalisation: import('../../../../platform/use-case.js').Handler, resetRecommendations: import('../../../../platform/use-case.js').Handler } }} handlers
 */
export function discoveryRoutes(handlers) {
  /** @param {import('fastify').FastifyInstance} app */
  return async (app) => {
    app.route(
      contractRoute(getDeck, async (request) =>
        handlers.getDeck(
          {},
          { actor: /** @type {any} */ (request).user ?? null, ip: clientIpOf(request) },
        ),
      ),
    );
    app.route(
      contractRoute(postDiscoverySignals, async (request) =>
        handlers.postSignals(request.body, {
          actor: /** @type {any} */ (request).user ?? null,
          ip: clientIpOf(request),
          idempotencyKey:
            typeof request.headers['idempotency-key'] === 'string'
              ? request.headers['idempotency-key']
              : undefined,
        }),
      ),
    );
    // Phase 17, Stage 2 (ADR 0060): the student's two learning controls.
    /** @param {any} request */
    const context = (request) => ({
      actor: request.user ?? null,
      ip: clientIpOf(request),
      idempotencyKey:
        typeof request.headers['idempotency-key'] === 'string'
          ? request.headers['idempotency-key']
          : undefined,
    });
    app.route(
      contractRoute(getPersonalisation, async (request) =>
        handlers.taste.getPersonalisation({}, context(request)),
      ),
    );
    app.route(
      contractRoute(putPersonalisation, async (request) =>
        handlers.taste.putPersonalisation(request.body, context(request)),
      ),
    );
    app.route(
      contractRoute(resetRecommendations, async (request) =>
        handlers.taste.resetRecommendations({}, context(request)),
      ),
    );
  };
}
