// @ts-check
import {
  getSearchFilters,
  getSearchSettings,
  likeFromSearch,
  putSearchSettings,
  searchPeople,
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
 * The search module's user routes (Phase 21). Request logs, validation details and Sentry
 * breadcrumbs for `/v1/search*` and `/v1/me/search-settings` are suppressed by
 * `platform/radar-privacy.js` (queries and target ids never reach a log).
 * @param {any} handlers
 */
export function searchRoutes(handlers) {
  /** @param {import('fastify').FastifyInstance} app */
  return async (app) => {
    app.route(
      contractRoute(searchPeople, async (request) =>
        handlers.searchPeople(request.query, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(likeFromSearch, async (request) =>
        handlers.like(request.params, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(getSearchFilters, async (request) =>
        handlers.getFilters({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(getSearchSettings, async (request) =>
        handlers.getSettings({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(putSearchSettings, async (request) =>
        handlers.putSettings(request.body, contextOf(request)),
      ),
    );
  };
}
