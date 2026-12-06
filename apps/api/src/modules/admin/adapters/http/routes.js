// @ts-check
import {
  actOnReport,
  adminLogin,
  adminLogout,
  createBan,
  decidePhoto,
  decideVerification,
  getVerificationImage,
  listAppeals,
  decideAppeal,
  listChatFlags,
  decideChatFlag,
  chatRulePrecision,
  listVerificationRequests,
  getVerificationRequestImage,
  decideVerificationRequest,
  listContentReports,
  actOnContentReport,
  listClubRequests,
  getClubRequestEvidence,
  decideClubRequest,
  listAdminClubs,
  updateAdminClub,
  hideAdminClub,
  listClubPosters,
  revokeClubGrant,
  listPostReviews,
  decidePost,
  listAdminPosts,
  hideAdminPost,
  removeAdminPost,
  getPostHistory,
  pinAdminPost,
  unpinAdminPost,
  createAdminPost,
  getReport,
  getUser,
  liftBan,
  listAuditLog,
  listBans,
  listRestrictions,
  getRestriction,
  createRestriction,
  liftRestriction,
  reviewRestriction,
  listFlags,
  listOverdueDeletions,
  listPanels,
  listPhotoReviews,
  listReports,
  listVerificationReviews,
  putFlag,
  listExperiments,
  startExperiment,
  stopExperiment,
  getRecsMetrics,
  getFairnessReports,
  unblockUsers,
  listGrievances,
  resolveGrievance,
  createLawfulRequest,
  listLawfulRequests,
  decideLawfulRequest,
  getLawfulPackage,
  closeLawfulRequest,
} from '@vouch/contracts';
import { clientIpOf } from '../../../../platform/client-ip.js';
import { contractRoute } from '../../../../platform/routes.js';

/**
 * @param {any} request
 * @returns {import('../../../../platform/use-case.js').CallContext & { requestId: string }}
 */
function contextOf(request) {
  const key = request.headers['idempotency-key'];
  return {
    actor: request.user ?? null,
    idempotencyKey: typeof key === 'string' ? key : undefined,
    ip: clientIpOf(request),
    requestId: String(request.id),
  };
}

/**
 * HTTP adapter for admin: every route in the admin contracts. The platform's auth hook already
 * required a `vouch:admin` token and the IP allowlist (auth `admin`); the use cases add MFA,
 * the active-account check and roles.
 * @param {ReturnType<typeof import('../../application/admin.js').makeAdmin>} h
 */
export function adminRoutes(h) {
  /** @type {[any, (request: any) => unknown, Function][]} */
  const table = [
    [adminLogin, (r) => r.body, h.login],
    [adminLogout, () => ({}), h.logout],
    [listPanels, () => ({}), h.listPanels],
    [listOverdueDeletions, () => ({}), h.listOverdueDeletions],
    [unblockUsers, (r) => ({ ...r.params, ...r.body }), h.unblock],
    [listReports, (r) => r.query, h.listReports],
    [getReport, (r) => r.params, h.getReport],
    [actOnReport, (r) => ({ ...r.params, ...r.body }), h.actOnReport],
    [listPhotoReviews, (r) => r.query, h.listPhotoReviews],
    [decidePhoto, (r) => ({ ...r.params, ...r.body }), h.decidePhoto],
    [listVerificationReviews, (r) => r.query, h.listVerificationReviews],
    [decideVerification, (r) => ({ ...r.params, ...r.body }), h.decideVerification],
    [getVerificationImage, (r) => r.params, h.getVerificationImage],
    [listAppeals, (r) => r.query, h.listAppeals],
    [listGrievances, (r) => r.query, h.listGrievances],
    [resolveGrievance, (r) => ({ ...r.params, ...r.body }), h.resolveGrievance],
    [createLawfulRequest, (r) => r.body, h.createLawfulRequest],
    [listLawfulRequests, (r) => r.query, h.listLawfulRequests],
    [decideLawfulRequest, (r) => ({ ...r.params, ...r.body }), h.decideLawfulRequest],
    [getLawfulPackage, (r) => r.params, h.getLawfulPackage],
    [closeLawfulRequest, (r) => ({ ...r.params, ...r.body }), h.closeLawfulRequest],
    [decideAppeal, (r) => ({ ...r.params, ...r.body }), h.decideAppeal],
    [listChatFlags, (r) => r.query, h.listChatFlags],
    [decideChatFlag, (r) => ({ ...r.params, ...r.body }), h.decideChatFlag],
    [chatRulePrecision, () => ({}), h.chatRulePrecision],
    [listVerificationRequests, (r) => r.query, h.listVerificationRequests],
    [getVerificationRequestImage, (r) => r.params, h.getVerificationRequestImage],
    [decideVerificationRequest, (r) => ({ ...r.params, ...r.body }), h.decideVerificationRequest],
    [listContentReports, (r) => r.query, h.listContentReports],
    [actOnContentReport, (r) => ({ ...r.params, ...r.body }), h.actOnContentReport],
    [listClubRequests, (r) => r.query, h.listClubRequests],
    [getClubRequestEvidence, (r) => r.params, h.getClubRequestEvidence],
    [decideClubRequest, (r) => ({ ...r.params, ...r.body }), h.decideClubRequest],
    [listAdminClubs, (r) => r.query, h.listAdminClubs],
    [updateAdminClub, (r) => ({ ...r.params, ...r.body }), h.updateAdminClub],
    [hideAdminClub, (r) => ({ ...r.params, ...r.body }), h.hideAdminClub],
    [listClubPosters, (r) => r.query, h.listClubPosters],
    [revokeClubGrant, (r) => ({ ...r.params, ...r.body }), h.revokeClubGrant],
    [listPostReviews, (r) => r.query, h.listPostReviews],
    [decidePost, (r) => ({ ...r.params, ...r.body }), h.decidePost],
    [listAdminPosts, (r) => r.query, h.listAdminPosts],
    [hideAdminPost, (r) => ({ ...r.params, ...r.body }), h.hideAdminPost],
    [removeAdminPost, (r) => ({ ...r.params, ...r.body }), h.removeAdminPost],
    [getPostHistory, (r) => r.params, h.getPostHistory],
    [pinAdminPost, (r) => ({ ...r.params, ...r.body }), h.pinAdminPost],
    [unpinAdminPost, (r) => r.params, h.unpinAdminPost],
    [createAdminPost, (r) => r.body, h.createAdminPost],
    [getUser, (r) => r.params, h.getUser],
    [listBans, (r) => r.query, h.listBans],
    [createBan, (r) => r.body, h.createBan],
    [liftBan, (r) => r.params, h.liftBan],
    [listRestrictions, (r) => r.query, h.listRestrictions],
    [getRestriction, (r) => r.params, h.getRestriction],
    [createRestriction, (r) => r.body, h.createRestriction],
    [liftRestriction, (r) => r.params, h.liftRestriction],
    [reviewRestriction, (r) => ({ ...r.params, ...r.body }), h.reviewRestriction],
    [listAuditLog, (r) => r.query, h.listAuditLog],
    [listFlags, () => ({}), h.listFlags],
    [putFlag, (r) => ({ ...r.params, ...r.body }), h.putFlag],
    [listExperiments, () => ({}), h.listExperiments],
    [startExperiment, (r) => r.body, h.startExperiment],
    [stopExperiment, (r) => ({ ...r.params, ...r.body }), h.stopExperiment],
    [getRecsMetrics, (r) => r.query, h.getRecsMetrics],
    [getFairnessReports, () => ({}), h.getFairnessReports],
  ];
  /** @param {import('fastify').FastifyInstance} app */
  return async (app) => {
    for (const [endpoint, inputOf, handler] of table) {
      app.route(
        contractRoute(endpoint, async (request, reply) => {
          const result = await handler(inputOf(request), contextOf(request));
          reply.code(endpoint.response.status);
          return result;
        }),
      );
    }
  };
}
