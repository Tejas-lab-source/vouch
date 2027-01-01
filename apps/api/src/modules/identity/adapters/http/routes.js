// @ts-check
import {
  deleteAccount,
  exportData,
  listDevices,
  logout,
  refreshTokens,
  registerDevice,
  requestOtp,
  joinWaitlist,
  leaveWaitlist,
  revokeDevice,
  requestPhoneOtp,
  requestSignupPhoneOtp,
  verifySignupPhone,
  requestReverifyOtp,
  reverify,
  securityNotMe,
  setGradYear,
  giveBiometricConsent,
  withdrawBiometricConsent,
  giveRadarConsent,
  withdrawRadarConsent,
  giveGossipConsent,
  withdrawGossipConsent,
  getMyCampus,
  setMyCampus,
  requestCampusChange,
  cancelCampusChange,
  getNoticeConsent,
  acceptNotice,
  getStudentStatus,
  verifyOtp,
  verifyPhone,
} from '@vouch/contracts';
import { contractRoute } from '../../../../platform/routes.js';
import { clientIpOf } from '../../../../platform/client-ip.js';

export const REFRESH_COOKIE = 'vouch_refresh';

/** Cookie attributes for web refresh tokens (ADR 0011). */
const REFRESH_COOKIE_OPTIONS = /** @type {const} */ ({
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path: '/v1/auth/refresh',
});

/**
 * @typedef {object} IdentityHandlers
 * @property {import('../../../../platform/use-case.js').Handler} requestOtp
 * @property {import('../../../../platform/use-case.js').Handler} joinWaitlist
 * @property {import('../../../../platform/use-case.js').Handler} leaveWaitlist
 * @property {import('../../../../platform/use-case.js').Handler} verifyOtp
 * @property {import('../../../../platform/use-case.js').Handler} refresh
 * @property {import('../../../../platform/use-case.js').Handler} logout
 * @property {import('../../../../platform/use-case.js').Handler} listDevices
 * @property {import('../../../../platform/use-case.js').Handler} revokeDevice
 * @property {import('../../../../platform/use-case.js').Handler} registerDevice
 * @property {import('../../../../platform/use-case.js').Handler} deleteAccount
 * @property {import('../../../../platform/use-case.js').Handler} exportData
 * @property {import('../../../../platform/use-case.js').Handler} securityNotMe
 * @property {import('../../../../platform/use-case.js').Handler} setGradYear
 * @property {import('../../../../platform/use-case.js').Handler} giveBiometricConsent
 * @property {import('../../../../platform/use-case.js').Handler} getNoticeConsent
 * @property {import('../../../../platform/use-case.js').Handler} acceptNotice
 * @property {import('../../../../platform/use-case.js').Handler} withdrawBiometricConsent
 * @property {import('../../../../platform/use-case.js').Handler} getStudentStatus
 * @property {import('../../../../platform/use-case.js').Handler} giveRadarConsent
 * @property {import('../../../../platform/use-case.js').Handler} withdrawRadarConsent
 * @property {import('../../../../platform/use-case.js').Handler} giveGossipConsent
 * @property {import('../../../../platform/use-case.js').Handler} withdrawGossipConsent
 * @property {import('../../../../platform/use-case.js').Handler} getMyCampus
 * @property {import('../../../../platform/use-case.js').Handler} setMyCampus
 * @property {import('../../../../platform/use-case.js').Handler} requestCampusChange
 * @property {import('../../../../platform/use-case.js').Handler} cancelCampusChange
 * @property {import('../../../../platform/use-case.js').Handler} requestReverifyOtp
 * @property {import('../../../../platform/use-case.js').Handler} reverify
 * @property {import('../../../../platform/use-case.js').Handler} requestPhoneOtp
 * @property {import('../../../../platform/use-case.js').Handler} verifyPhone
 * @property {import('../../../../platform/use-case.js').Handler} requestSignupPhoneOtp  Phase 30
 * @property {import('../../../../platform/use-case.js').Handler} verifySignupPhone  Phase 30
 */

/**
 * The call context for a request: who is calling, from where, with which idempotency key.
 * @param {any} request
 * @returns {import('../../../../platform/use-case.js').CallContext}
 */
function contextOf(request) {
  const key = request.headers['idempotency-key'];
  return {
    actor: request.user ?? null,
    idempotencyKey: typeof key === 'string' ? key : undefined,
    ip: clientIpOf(request),
    refreshCookie: request.cookies?.vouch_refresh,
  };
}

/**
 * Returns tokens in the body (mobile) or sets the refresh token as a cookie (web).
 * @param {any} reply
 * @param {{ refreshToken: string, refreshTokenExpiresAt: string }} tokens
 * @param {'body' | 'cookie'} transport
 */
function deliverTokens(reply, tokens, transport) {
  if (transport !== 'cookie') return tokens;
  reply.setCookie(REFRESH_COOKIE, tokens.refreshToken, {
    ...REFRESH_COOKIE_OPTIONS,
    expires: new Date(tokens.refreshTokenExpiresAt),
  });
  const { refreshToken: _omitted, ...rest } = tokens;
  return rest;
}

/**
 * HTTP adapter for identity: thin mapping from contract routes to use cases.
 * @param {IdentityHandlers} handlers
 */
export function identityRoutes(handlers) {
  /** @param {import('fastify').FastifyInstance} app */
  return async (app) => {
    app.route(
      contractRoute(getStudentStatus, async (request) =>
        handlers.getStudentStatus(undefined, contextOf(request)),
      ),
    );

    app.route(
      contractRoute(requestOtp, async (request) =>
        handlers.requestOtp(request.body, contextOf(request)),
      ),
    );

    // Phase 33, Stage 6: the waitlist for colleges that are not open yet.
    app.route(
      contractRoute(joinWaitlist, async (request) =>
        handlers.joinWaitlist(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(leaveWaitlist, async (request) =>
        handlers.leaveWaitlist(request.body, contextOf(request)),
      ),
    );

    app.route(
      contractRoute(verifyOtp, async (request, reply) => {
        const body = /** @type {any} */ (request.body);
        const result = await handlers.verifyOtp(body, contextOf(request));
        return { ...result, tokens: deliverTokens(reply, result.tokens, body.tokenTransport) };
      }),
    );

    app.route(
      contractRoute(refreshTokens, async (request, reply) => {
        const body = /** @type {any} */ (request.body);
        const result = await handlers.refresh(body, contextOf(request));
        return { tokens: deliverTokens(reply, result.tokens, body.tokenTransport) };
      }),
    );

    app.route(
      contractRoute(logout, async (request, reply) => {
        const result = await handlers.logout({}, contextOf(request));
        reply.clearCookie(REFRESH_COOKIE, REFRESH_COOKIE_OPTIONS);
        return result;
      }),
    );

    app.route(
      contractRoute(listDevices, async (request) => handlers.listDevices({}, contextOf(request))),
    );
    app.route(
      contractRoute(revokeDevice, async (request) =>
        handlers.revokeDevice(request.params, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(registerDevice, async (request) =>
        handlers.registerDevice(request.body, contextOf(request)),
      ),
    );

    app.route(
      contractRoute(deleteAccount, async (request, reply) => {
        const result = await handlers.deleteAccount({}, contextOf(request));
        reply.code(deleteAccount.response.status);
        return result;
      }),
    );

    app.route(
      contractRoute(exportData, async (request) => handlers.exportData({}, contextOf(request))),
    );

    app.route(
      contractRoute(securityNotMe, async (request) =>
        handlers.securityNotMe(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(withdrawBiometricConsent, async (request) =>
        handlers.withdrawBiometricConsent({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(giveBiometricConsent, async (request) =>
        handlers.giveBiometricConsent(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(giveRadarConsent, async (request) =>
        handlers.giveRadarConsent(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(withdrawRadarConsent, async (request) =>
        handlers.withdrawRadarConsent({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(giveGossipConsent, async (request) =>
        handlers.giveGossipConsent(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(withdrawGossipConsent, async (request) =>
        handlers.withdrawGossipConsent({}, contextOf(request)),
      ),
    );
    // Phase 26: college and campus.
    app.route(
      contractRoute(getMyCampus, async (request) => handlers.getMyCampus({}, contextOf(request))),
    );
    app.route(
      contractRoute(setMyCampus, async (request) =>
        handlers.setMyCampus(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(requestCampusChange, async (request) =>
        handlers.requestCampusChange(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(cancelCampusChange, async (request) =>
        handlers.cancelCampusChange({}, contextOf(request)),
      ),
    );
    // Phase 15B (D10): a new privacy notice is asked for at the next sign-in.
    app.route(
      contractRoute(getNoticeConsent, async (request) =>
        handlers.getNoticeConsent({}, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(acceptNotice, async (request) =>
        handlers.acceptNotice(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(setGradYear, async (request) =>
        handlers.setGradYear(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(requestReverifyOtp, async (request) =>
        handlers.requestReverifyOtp(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(reverify, async (request) =>
        handlers.reverify(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(requestPhoneOtp, async (request) =>
        handlers.requestPhoneOtp(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(verifyPhone, async (request) =>
        handlers.verifyPhone(request.body, contextOf(request)),
      ),
    );
    // Phase 30 (ADR 0138): phone first, before an account exists.
    app.route(
      contractRoute(requestSignupPhoneOtp, async (request) =>
        handlers.requestSignupPhoneOtp(request.body, contextOf(request)),
      ),
    );
    app.route(
      contractRoute(verifySignupPhone, async (request) =>
        handlers.verifySignupPhone(request.body, contextOf(request)),
      ),
    );
  };
}
