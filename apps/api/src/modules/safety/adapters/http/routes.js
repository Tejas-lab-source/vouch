// @ts-check
import {
  acknowledgeWarning,
  getAppealStatus,
  getMyVerificationRequest,
  listMyWarnings,
  submitAppeal,
  submitGrievance,
  blockUser,
  completeFaceCheck,
  completeFaceCheckFromLink,
  createFaceCheckWebLink,
  createIdDocumentUploads,
  createReferencePhotoUpload,
  getVerificationStatus,
  startFaceCheck,
  startFaceCheckFromLink,
  submitReferencePhoto,
  uploadVerificationImage,
  createIdCardUploads,
  listMyBlocks,
  reportUser,
  reportContent,
  submitIdCard,
  unblockUser,
} from '@vouch/contracts';
import { contractRoute } from '../../../../platform/routes.js';
import { clientIpOf } from '../../../../platform/client-ip.js';

/**
 * Upload fix (ADR 0146): the API origin for a verification upload target's `url`. Behind
 * Render's proxy the hop to the app is plain HTTP, so the proxy's `x-forwarded-proto` decides.
 * The `url` is informational: the apps send the image to `uploadVerificationImage` by its id,
 * through their API client, so a forged header changes nothing but this text.
 * @param {import('fastify').FastifyRequest} request
 */
function apiOriginOf(request) {
  const forwarded = String(request.headers['x-forwarded-proto'] ?? '')
    .split(',')[0]
    ?.trim();
  const protocol = forwarded === 'https' ? 'https' : request.protocol;
  return `${protocol}://${request.host}`;
}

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
    // Upload fix (ADR 0146): the API's own origin, for the upload targets it hands out.
    apiOrigin: apiOriginOf(request),
  };
}

/**
 * HTTP adapter for safety: blocking (Phase 7), reports and the ID-card fallback (Phase 10).
 * Phase 15A adds the Path 2 steps (ADR 0032), warnings, appeals and verification requests.
 * @param {Record<'submitGrievance' | 'reportContent' | 'listMyWarnings' | 'acknowledgeWarning' | 'submitAppeal' | 'getAppealStatus' | 'getMyVerificationRequest' | 'block' | 'report' | 'createIdCardUploads' | 'submitIdCard' | 'listMyBlocks' | 'unblockMine' | 'getVerificationStatus' | 'createReferencePhotoUpload' | 'submitReferencePhoto' | 'startFaceCheck' | 'completeFaceCheck' | 'createFaceCheckWebLink' | 'startFaceCheckFromLink' | 'completeFaceCheckFromLink' | 'createIdDocumentUploads' | 'storeVerificationImage', import('../../../../platform/use-case.js').Handler>} handlers
 */
export function safetyRoutes(handlers) {
  /** @param {import('fastify').FastifyInstance} app */
  return async (app) => {
    app.route(
      contractRoute(blockUser, async (request) => handlers.block(request.body, contextOf(request))),
    );
    app.route(
      contractRoute(listMyBlocks, async (request) => handlers.listMyBlocks({}, contextOf(request))),
    );
    app.route(
      contractRoute(unblockUser, async (request) =>
        handlers.unblockMine(request.params, contextOf(request)),
      ),
    );
    for (const [endpoint, handler] of /** @type {const} */ ([
      [reportUser, handlers.report],
      [createIdCardUploads, handlers.createIdCardUploads],
      [submitIdCard, handlers.submitIdCard],
    ])) {
      app.route(
        contractRoute(endpoint, async (request, reply) => {
          const result = await handler(request.body, contextOf(request));
          reply.code(endpoint.response.status);
          return result;
        }),
      );
    }
    app.route(
      contractRoute(getVerificationStatus, async (request) =>
        handlers.getVerificationStatus({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(createReferencePhotoUpload, async (request, reply) => {
        reply.code(201);
        return handlers.createReferencePhotoUpload(request.body, contextOf(request));
      }),
    );
    app.route(
      contractRoute(uploadVerificationImage, async (request) =>
        handlers.storeVerificationImage(
          { uploadId: /** @type {any} */ (request.params).uploadId, bytes: request.body },
          contextOf(request),
        ),
      ),
    );
    app.route(
      contractRoute(submitReferencePhoto, async (request, reply) => {
        reply.code(201);
        return handlers.submitReferencePhoto(request.body, contextOf(request));
      }),
    );
    app.route(
      contractRoute(startFaceCheck, async (request, reply) => {
        reply.code(201);
        return handlers.startFaceCheck({}, contextOf(request));
      }),
    );
    app.route(
      contractRoute(completeFaceCheck, async (request) =>
        handlers.completeFaceCheck(
          { .../** @type {any} */ (request.body), id: /** @type {any} */ (request.params).id },
          contextOf(request),
        ),
      ),
    );
    app.route(
      contractRoute(createFaceCheckWebLink, async (request, reply) => {
        reply.code(201);
        return handlers.createFaceCheckWebLink({}, contextOf(request));
      }),
    );
    app.route(
      contractRoute(startFaceCheckFromLink, async (request, reply) => {
        reply.code(201);
        return handlers.startFaceCheckFromLink(request.body, contextOf(request));
      }),
    );
    app.route(
      contractRoute(completeFaceCheckFromLink, async (request) =>
        handlers.completeFaceCheckFromLink(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(createIdDocumentUploads, async (request, reply) => {
        reply.code(201);
        return handlers.createIdDocumentUploads(request.body, contextOf(request));
      }),
    );
    app.route(
      contractRoute(listMyWarnings, async (request) =>
        handlers.listMyWarnings({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(acknowledgeWarning, async (request) =>
        handlers.acknowledgeWarning(request.params, contextOf(request)),
      ),
    );
    // Phase 15B (ADR 0041): report a club post or a club.
    app.route(
      contractRoute(reportContent, async (request, reply) => {
        reply.code(201);
        return handlers.reportContent(request.body, contextOf(request));
      }),
    );
    app.route(
      contractRoute(submitGrievance, async (request, reply) => {
        reply.code(201);
        return handlers.submitGrievance(request.body, contextOf(request));
      }),
    );
    app.route(
      contractRoute(submitAppeal, async (request, reply) => {
        reply.code(201);
        return handlers.submitAppeal(request.body, contextOf(request));
      }),
    );
    app.route(
      contractRoute(getAppealStatus, async (request) =>
        handlers.getAppealStatus(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(getMyVerificationRequest, async (request) =>
        handlers.getMyVerificationRequest({}, contextOf(request)),
      ),
    );
  };
}
