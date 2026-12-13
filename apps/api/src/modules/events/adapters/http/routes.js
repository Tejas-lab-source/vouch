// @ts-check
import {
  applyAsHost,
  cancelEvent,
  cancelJoin,
  createEvent,
  createEventUpload,
  decideJoinRequests,
  getEvent,
  getEventAddress,
  getEventHost,
  getEventSettings,
  getEventV2,
  getEventsConfig,
  listAttendees,
  listEvents,
  listJoinRequests,
  listMyEvents,
  markAttendance,
  putAttendance,
  putEventSettings,
  rateHost,
  removeAttendee,
  requestJoin,
  updateEvent,
  updateEventV2,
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
 * The events module's user routes (Phase 23). Request logs, validation details and Sentry
 * breadcrumbs for `/v1/events*`, `/v1/me/host*` and `/v1/me/event-settings` are suppressed by
 * `platform/radar-privacy.js` (a private venue's address travels on these routes). The address
 * response is never cached.
 * @param {any} h
 */
export function eventsRoutes(h) {
  /** @param {import('fastify').FastifyInstance} app */
  return async (app) => {
    /** @param {any} endpoint @param {(request: any) => unknown} input @param {(input: any, ctx: any) => Promise<unknown>} call */
    const route = (endpoint, input, call) =>
      app.route(
        contractRoute(endpoint, async (request) => call(input(request), contextOf(request))),
      );

    route(getEventsConfig, () => ({}), h.config);
    route(getEventHost, () => ({}), h.getHost);
    route(applyAsHost, (r) => r.body, h.apply);
    app.route(
      contractRoute(createEventUpload, async (request, reply) => {
        reply.code(201);
        return h.createUpload(request.body, contextOf(request));
      }),
    );
    route(getEventSettings, () => ({}), h.getSettings);
    route(putEventSettings, (r) => r.body, h.putSettings);
    // `/v1/events/mine` is registered before `/v1/events/:eventId` (the router prefers static).
    route(listMyEvents, (r) => r.query, h.mine);
    route(listEvents, (r) => r.query, h.list);
    // Phase 26: v1 keeps a host on every event, so club events are read and edited through v2.
    route(getEvent, (r) => ({ ...r.params, v1: true }), h.get);
    route(getEventV2, (r) => r.params, h.get);
    route(createEvent, (r) => r.body, h.create);
    route(updateEvent, (r) => ({ ...r.params, ...r.body, v1: true }), h.update);
    route(updateEventV2, (r) => ({ ...r.params, ...r.body }), h.update);
    route(cancelEvent, (r) => r.params, h.cancel);
    route(requestJoin, (r) => ({ ...r.params, ...r.body }), h.requestJoin);
    route(cancelJoin, (r) => r.params, h.cancelJoin);
    route(putAttendance, (r) => ({ ...r.params, ...r.body }), h.setAttendance);
    route(listJoinRequests, (r) => ({ ...r.params, ...r.query }), h.listRequests);
    route(decideJoinRequests, (r) => ({ ...r.params, ...r.body }), h.decideRequests);
    route(listAttendees, (r) => r.params, h.attendees);
    route(markAttendance, (r) => ({ ...r.params, ...r.body }), h.markAttendance);
    route(removeAttendee, (r) => r.params, h.removeAttendee);
    app.route({
      ...contractRoute(getEventAddress, async (request, reply) => {
        reply.header('Cache-Control', 'no-store');
        return h.address(request.params, contextOf(request));
      }),
    });
    route(rateHost, (r) => ({ ...r.params, ...r.body }), h.rate);
  };
}
