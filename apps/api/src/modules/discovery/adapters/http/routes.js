// @ts-check
import { getDeck, postDiscoverySignals } from '@vouch/contracts';
import { contractRoute } from '../../../../platform/routes.js';
import { clientIpOf } from '../../../../platform/client-ip.js';

/**
 * HTTP adapter for discovery.
 * @param {{ getDeck: import('../../../../platform/use-case.js').Handler, postSignals: import('../../../../platform/use-case.js').Handler }} handlers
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
  };
}
