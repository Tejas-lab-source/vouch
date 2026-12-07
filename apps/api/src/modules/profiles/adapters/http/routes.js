// @ts-check
import { createHash } from 'node:crypto';
import {
  completeOnboarding,
  deleteMyPhoto,
  deleteProfileSection,
  getMyProfile,
  getProfileCatalogs,
  getProfilePreview,
  getProfilePrivacy,
  putProfilePrivacy,
  snoozeProfilePrivacyPrompt,
  profileCatalogDocument,
  saveOnboardingStep,
  putProfileSection,
  reorderMyPhotos,
  updateMyProfile,
} from '@vouch/contracts';
import { contractRoute } from '../../../../platform/routes.js';
import { clientIpOf } from '../../../../platform/client-ip.js';

/**
 * @param {any} request
 * @returns {import('../../../../platform/use-case.js').CallContext}
 */
function contextOf(request) {
  const key = request.headers['idempotency-key'];
  return {
    actor: request.user ?? null,
    idempotencyKey: typeof key === 'string' ? key : undefined,
    ip: clientIpOf(request),
  };
}

/**
 * HTTP adapter for profiles.
 * @param {ReturnType<typeof import('../../application/profile.js').makeProfileUseCases> & ReturnType<typeof import('../../application/privacy.js').makePrivacyUseCases>} handlers
 */
export function profilesRoutes(handlers) {
  /** @param {import('fastify').FastifyInstance} app */
  return async (app) => {
    app.route(
      contractRoute(getMyProfile, async (request) => handlers.getMyProfile({}, contextOf(request))),
    );
    app.route(
      contractRoute(updateMyProfile, async (request) =>
        handlers.updateMyProfile(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(putProfileSection, async (request) => {
        const params = /** @type {{ type: string }} */ (request.params);
        const body = /** @type {object} */ (request.body);
        return handlers.putSection({ ...body, type: params.type }, contextOf(request));
      }),
    );
    app.route(
      contractRoute(deleteProfileSection, async (request) =>
        handlers.deleteSection(request.params, contextOf(request)),
      ),
    );
    // The catalog is static per release: one document, one ETag, cacheable by the client.
    const catalog = profileCatalogDocument();
    const etag = `"${createHash('sha256').update(JSON.stringify(catalog)).digest('hex').slice(0, 16)}"`;
    app.route(
      contractRoute(getProfileCatalogs, async (request, reply) => {
        reply.header('cache-control', 'private, max-age=3600').header('etag', etag);
        if (request.headers['if-none-match'] === etag) return reply.code(304).send();
        return catalog;
      }),
    );
    app.route(
      contractRoute(saveOnboardingStep, async (request) =>
        handlers.saveOnboardingStep(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(completeOnboarding, async (request) =>
        handlers.completeOnboarding({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(deleteMyPhoto, async (request) =>
        handlers.deleteMyPhoto(request.params, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(reorderMyPhotos, async (request) =>
        handlers.reorderMyPhotos(request.body, contextOf(request)),
      ),
    );
    // Phase 20 (ADR 0080). Responses carry private data of the caller: never cached.
    app.route(
      contractRoute(getProfilePrivacy, async (request, reply) => {
        reply.header('cache-control', 'private, no-store');
        return handlers.getProfilePrivacy({}, contextOf(request));
      }),
    );
    app.route(
      contractRoute(putProfilePrivacy, async (request, reply) => {
        reply.header('cache-control', 'private, no-store');
        return handlers.putProfilePrivacy(request.body, contextOf(request));
      }),
    );
    app.route(
      contractRoute(snoozeProfilePrivacyPrompt, async (request, reply) => {
        reply.header('cache-control', 'private, no-store');
        return handlers.snoozeProfilePrivacyPrompt({}, contextOf(request));
      }),
    );
    app.route(
      contractRoute(getProfilePreview, async (request, reply) => {
        reply.header('cache-control', 'private, no-store');
        return handlers.getProfilePreview({}, contextOf(request));
      }),
    );
  };
}
