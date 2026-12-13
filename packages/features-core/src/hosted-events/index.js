// @ts-check
import {
  applyAsHost,
  cancelEvent,
  cancelEventJoin,
  createEvent,
  createClubEvent,
  createEventUpload,
  decideEventJoinRequests,
  getEventV2,
  getEventAddress,
  getEventHost,
  getEventSettings,
  getEventsConfig,
  listEventAttendees,
  listEventJoinRequests,
  listEvents,
  listMyEvents,
  markEventAttendance,
  putEventAttendance,
  putEventSettings,
  rateEventHost,
  removeEventAttendee,
  reportContent,
  reportUser,
  requestEventJoin,
  updateEventV2,
} from '@vouch/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { uploadClubImage } from '../clubs/index.js';
import { useFlags, useServices } from '../react.jsx';

/**
 * Hosted events on the client (Phase 23, ADRs 0105 to 0112). The server decides who may see,
 * host and join; these hooks only carry its answers. Rules that hold here:
 * - a private venue's exact address is fetched only through `useEventAddress`, is never put in
 *   the query cache for longer than the screen (`gcTime: 0`), and is never logged or tracked;
 * - money is display-only: the server's payment notice is shown as sent;
 * - nothing here uses GPS or distances.
 * Not to be confused with `../events` (the realtime event hub).
 */

/** Flags (`GET /v1/config`). All off by default and in production. */
export const EVENTS_FLAG = 'events.v1';
export const EVENTS_PRIVATE_FLAG = 'events.private_venues';
export const EVENTS_TRIPS_FLAG = 'events.trips';

/** Sections of the Events tab, in order. */
export const EVENT_SECTIONS = /** @type {const} */ ([
  { value: 'today', labelKey: 'events.section.today' },
  { value: 'weekend', labelKey: 'events.section.weekend' },
  { value: 'week', labelKey: 'events.section.week' },
  { value: 'later', labelKey: 'events.section.later' },
]);

/** The roles of "My events". */
export const MY_EVENT_ROLES = /** @type {const} */ ([
  { value: 'going', labelKey: 'events.mine.going' },
  { value: 'requested', labelKey: 'events.mine.requested' },
  { value: 'hosting', labelKey: 'events.mine.hosting' },
  { value: 'past', labelKey: 'events.mine.past' },
]);

export const eventKeys = Object.freeze({
  all: () => /** @type {const} */ (['vouch', 'hosted-events']),
  config: () => /** @type {const} */ (['vouch', 'hosted-events', 'config']),
  host: () => /** @type {const} */ (['vouch', 'hosted-events', 'host']),
  settings: () => /** @type {const} */ (['vouch', 'hosted-events', 'settings']),
  /** @param {object} filters */
  list: (filters) => /** @type {const} */ (['vouch', 'hosted-events', 'list', filters]),
  /** @param {string} role */
  mine: (role) => /** @type {const} */ (['vouch', 'hosted-events', 'mine', role]),
  /** @param {string} id */
  detail: (id) => /** @type {const} */ (['vouch', 'hosted-events', 'detail', id]),
  /** @param {string} id @param {string} status */
  requests: (id, status) =>
    /** @type {const} */ (['vouch', 'hosted-events', 'requests', id, status]),
  /** @param {string} id */
  attendees: (id) => /** @type {const} */ (['vouch', 'hosted-events', 'attendees', id]),
  /** @param {string} id */
  address: (id) => /** @type {const} */ (['vouch', 'hosted-events', 'address', id]),
});

/** Whether hosted events are on for me. */
export function useEventsEnabled() {
  return new Map(Object.entries(useFlags())).get(EVENTS_FLAG) === true;
}

/** @returns {string} A v7-shaped id for a new event (also its idempotency key). */
export const newEventId = () => {
  const bytes = new Uint8Array(16);
  /** @type {any} */ (globalThis).crypto.getRandomValues(bytes);
  const time = BigInt(Date.now());
  bytes.set(
    [40, 32, 24, 16, 8, 0].map((shift) => Number((time >> BigInt(shift)) & 0xffn)),
    0,
  );
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

/**
 * What kind of problem an error is, for a generic message (never why).
 * @param {unknown} error
 * @returns {'disabled' | 'restricted' | 'notFound' | 'notAvailable' | 'rejected' | 'conflict' | 'limit' | 'offline' | 'error'}
 */
export function eventErrorKind(error) {
  const code = /** @type {{ code?: string } | null} */ (error)?.code;
  switch (code) {
    case 'FEATURE_DISABLED':
      return 'disabled';
    case 'FEATURE_RESTRICTED':
    case 'EVENT_HOST_INELIGIBLE':
    case 'FORBIDDEN':
      return 'restricted';
    case 'NOT_FOUND':
      return 'notFound';
    case 'ADDRESS_NOT_AVAILABLE':
      return 'notAvailable';
    case 'EVENT_TEXT_REJECTED':
      return 'rejected';
    case 'CONFLICT':
      return 'conflict';
    case 'RATE_LIMITED':
      return 'limit';
    default:
      return error instanceof TypeError || code === 'NETWORK_ERROR' ? 'offline' : 'error';
  }
}

/**
 * The button a person sees on an event, from the card or detail.
 * @param {{ mine: boolean, join: string | null, full: boolean, status?: string }} event
 * @returns {'manage' | 'request' | 'waitlist' | 'requested' | 'waitlisted' | 'going' | 'declined' | 'none'}
 */
export function joinAction(event) {
  if (event.mine) return 'manage';
  switch (event.join) {
    case 'requested':
      return 'requested';
    case 'waitlisted':
      return 'waitlisted';
    case 'approved':
      return 'going';
    case 'declined':
    case 'removed':
      return 'declined';
    default:
      return event.full ? 'waitlist' : 'request';
  }
}

/**
 * A new event form's starting values (nothing is preselected for safety-relevant fields).
 * @param {{ localityId?: string, category?: string }} [seed]
 */
export function blankEventForm(seed = {}) {
  const start = new Date(Date.now() + 24 * 3600_000);
  start.setMinutes(0, 0, 0);
  return {
    title: '',
    category: seed.category ?? '',
    description: '',
    rules: '',
    startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 2 * 3600_000).toISOString(),
    venueType: /** @type {'public' | 'private'} */ ('public'),
    localityId: seed.localityId ?? '',
    address: '',
    capacity: 20,
    cost: /** @type {{ kind: 'free' | 'at_venue' | 'upfront', amountInr: number | null }} */ ({
      kind: 'free',
      amountInr: null,
    }),
    alcohol: false,
    minAge: /** @type {number | null} */ (null),
    womenOnly: false,
    audience: /** @type {'my_college' | 'all'} */ ('my_college'),
    autoApprove: false,
    /** Null: no cover; undefined (an edit): keep the current one. */
    coverUploadId: /** @type {string | null | undefined} */ (null),
  };
}

/**
 * The first problem with a form, as an i18n key, or null. Mirrors the contract's checks so the
 * screen can say so before any request; the server is still the authority.
 * @param {ReturnType<typeof blankEventForm>} form
 * @returns {string | null}
 */
export function eventFormProblem(form) {
  if (!form.title.trim()) return 'events.form.errTitle';
  if (!form.category) return 'events.form.errCategory';
  if (!form.description.trim()) return 'events.form.errDescription';
  if (!form.rules.trim()) return 'events.form.errRules';
  if (!form.localityId) return 'events.form.errLocality';
  if (!form.address.trim()) return 'events.form.errAddress';
  if (new Date(form.endsAt) <= new Date(form.startsAt)) return 'events.form.errEnds';
  if (form.alcohol && form.minAge === null) return 'events.form.errMinAge';
  if ((form.cost.kind === 'free') !== (form.cost.amountInr === null)) return 'events.form.errCost';
  if (!Number.isInteger(form.capacity) || form.capacity < 2) return 'events.form.errCapacity';
  return null;
}

/** @param {{ enabled?: boolean }} [options] */
export function useEventsConfig({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: eventKeys.config(),
    queryFn: () => getEventsConfig(client),
    enabled,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
}

/** My host status (works with the flag off: `enabled: false`). */
export function useEventHost() {
  const { client } = useServices();
  return useQuery({
    queryKey: eventKeys.host(),
    queryFn: () => getEventHost(client),
    retry: false,
  });
}

/** @param {{ enabled?: boolean }} [options] */
export function useEventSettings({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: eventKeys.settings(),
    queryFn: () => getEventSettings(client),
    enabled,
    retry: false,
  });
}

export function useUpdateEventSettings() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /**
     * Changes one or both settings; the one left out is carried over unchanged (the trusted
     * contact is kept sealed on the server).
     * @param {{ hideFromFeed?: boolean, trustedContact?: { name: string, contact: string } | null }} change
     */
    mutationFn: (change) => {
      const current = /** @type {{ hideFromFeed?: boolean, trustedContact?: any } | undefined} */ (
        queryClient.getQueryData(eventKeys.settings())
      );
      return putEventSettings(client, {
        body: {
          hideFromFeed: change.hideFromFeed ?? current?.hideFromFeed ?? false,
          trustedContact:
            change.trustedContact !== undefined
              ? change.trustedContact
              : (current?.trustedContact ?? null),
        },
      });
    },
    onSuccess: (settings) => {
      queryClient.setQueryData(eventKeys.settings(), settings);
      void queryClient.invalidateQueries({ queryKey: eventKeys.config() });
    },
  });
}

/** Longest trusted-contact name and phone/email the server keeps (contracts `EventSettings`). */
export const TRUSTED_CONTACT_LIMITS = Object.freeze({ name: 80, contact: 120 });

/**
 * What is wrong with a trusted contact before saving (an i18n key), or null. Both fields are
 * needed; the contact must look like a phone number or an email address.
 * @param {{ name: string, contact: string }} value
 * @returns {'events.settings.trusted.needName' | 'events.settings.trusted.needContact' | 'events.settings.trusted.badContact' | null}
 */
export function trustedContactProblem({ name, contact }) {
  const n = name.trim();
  const c = contact.trim();
  if (!n || n.length > TRUSTED_CONTACT_LIMITS.name) return 'events.settings.trusted.needName';
  if (!c) return 'events.settings.trusted.needContact';
  const phone = /^\+?[0-9][0-9 ()-]{6,18}[0-9]$/.test(c);
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c);
  if (c.length > TRUSTED_CONTACT_LIMITS.contact || (!phone && !email)) {
    return 'events.settings.trusted.badContact';
  }
  return null;
}

/**
 * Uploads an event cover (hosts) or an organiser document (Verified Organiser applications):
 * create, PUT, confirm, through the same media pipeline as photos. A cover is checked before the
 * event can go live; a document is private (staff only). Returns the upload id.
 */
export function useEventUpload() {
  const { client, photoIo } = useServices();
  return useMutation({
    /** @param {{ purpose: 'event_cover' | 'event_organiser_doc', file: any, onProgress?: (f: number) => void }} input */
    mutationFn: ({ purpose, file, onProgress }) => {
      if (!photoIo) throw new Error('no photo io');
      return uploadClubImage({
        client,
        io: photoIo,
        file,
        onProgress,
        create: (f) => createEventUpload(client, { body: { purpose, file: f } }),
      });
    },
  });
}

/** Applies to host. */
export function useApplyAsHost() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {Parameters<typeof applyAsHost>[1]['body']} body */
    mutationFn: (body) => applyAsHost(client, { body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: eventKeys.host() }),
  });
}

/**
 * Upcoming events for the tab, with filters.
 * @param {{ section?: string, category?: string, date?: string, city?: string, localityId?: string, cost?: 'free' | 'paid', womenOnly?: boolean, myCollegeOnly?: boolean, myCampusOnly?: boolean }} filters
 * @param {{ enabled?: boolean }} [options]
 */
export function useEventList(filters, { enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: eventKeys.list(filters),
    queryFn: () => listEvents(client, { query: /** @type {any} */ (filters) }),
    enabled,
    retry: false,
  });
}

/** @param {'hosting' | 'going' | 'requested' | 'past'} role @param {{ enabled?: boolean }} [options] */
export function useMyEvents(role, { enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: eventKeys.mine(role),
    queryFn: () => listMyEvents(client, { query: { role } }),
    enabled,
    retry: false,
  });
}

/** @param {string | undefined} eventId */
export function useEventDetail(eventId) {
  const { client } = useServices();
  return useQuery({
    queryKey: eventKeys.detail(eventId ?? ''),
    queryFn: () => getEventV2(client, { params: { eventId: /** @type {string} */ (eventId) } }),
    enabled: Boolean(eventId),
    retry: false,
  });
}

/**
 * The exact address of a private venue. Held only while the screen is open (no cache time),
 * never persisted, never logged. Fails with `notAvailable` outside the reveal window.
 * @param {string | undefined} eventId @param {{ enabled?: boolean }} [options]
 */
export function useEventAddress(eventId, { enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: eventKeys.address(eventId ?? ''),
    queryFn: () =>
      getEventAddress(client, { params: { eventId: /** @type {string} */ (eventId) } }),
    enabled: enabled && Boolean(eventId),
    retry: false,
    gcTime: 0,
    staleTime: 0,
  });
}

/** Creates an event (the id is chosen here, so a retry is the same event). */
export function useCreateEvent() {
  const { client, newId } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /**
     * Phase 26 (stage E): with `clubId`, the club hosts it (a member of the club creates it).
     * @param {{ eventId?: string, event: ReturnType<typeof blankEventForm>, clubId?: string }} input
     */
    mutationFn: ({ eventId, event, clubId }) => {
      const body = /** @type {any} */ ({ eventId: eventId ?? (newId ?? newEventId)(), event });
      return clubId
        ? createClubEvent(client, { params: { id: clubId }, body })
        : createEvent(client, { body });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: eventKeys.all() });
      queryClient.invalidateQueries({ queryKey: ['vouch', 'clubs', 'events'] });
    },
  });
}

export function useUpdateEvent() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ eventId: string, event: ReturnType<typeof blankEventForm> }} input */
    mutationFn: ({ eventId, event }) =>
      updateEventV2(client, { params: { eventId }, body: /** @type {any} */ ({ event }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: eventKeys.all() }),
  });
}

export function useCancelEvent() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {string} eventId */
    mutationFn: (eventId) => cancelEvent(client, { params: { eventId } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: eventKeys.all() }),
  });
}

/** Asks to join. `{ eventId, acceptedSafetyTips?, hideMe? }`. */
export function useRequestJoin() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ eventId: string, acceptedSafetyTips?: boolean, hideMe?: boolean }} input */
    mutationFn: ({ eventId, ...body }) => requestEventJoin(client, { params: { eventId }, body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: eventKeys.all() }),
  });
}

export function useCancelJoin() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {string} eventId */
    mutationFn: (eventId) => cancelEventJoin(client, { params: { eventId } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: eventKeys.all() }),
  });
}

/** "Hide me" from the public attendee preview (still counted). */
export function useSetHideMe() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ eventId: string, hideMe: boolean }} input */
    mutationFn: ({ eventId, hideMe }) =>
      putEventAttendance(client, { params: { eventId }, body: { hideMe } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: eventKeys.all() }),
  });
}

/** @param {string | undefined} eventId @param {'requested' | 'waitlisted' | 'approved' | 'declined'} status */
export function useJoinRequests(eventId, status = 'requested') {
  const { client } = useServices();
  return useQuery({
    queryKey: eventKeys.requests(eventId ?? '', status),
    queryFn: () =>
      listEventJoinRequests(client, {
        params: { eventId: /** @type {string} */ (eventId) },
        query: /** @type {any} */ ({ status }),
      }),
    enabled: Boolean(eventId),
    retry: false,
  });
}

/** Approves or declines one or many requests. */
export function useDecideRequests() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ eventId: string, userIds: string[], decision: 'approve' | 'decline' }} input */
    mutationFn: ({ eventId, userIds, decision }) =>
      decideEventJoinRequests(client, { params: { eventId }, body: { userIds, decision } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: eventKeys.all() }),
  });
}

/** @param {string | undefined} eventId */
export function useEventAttendees(eventId) {
  const { client } = useServices();
  return useQuery({
    queryKey: eventKeys.attendees(eventId ?? ''),
    queryFn: () =>
      listEventAttendees(client, { params: { eventId: /** @type {string} */ (eventId) } }),
    enabled: Boolean(eventId),
    retry: false,
  });
}

export function useMarkAttendance() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ eventId: string, body: any }} input */
    mutationFn: ({ eventId, body }) => markEventAttendance(client, { params: { eventId }, body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: eventKeys.all() }),
  });
}

export function useRemoveAttendee() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ eventId: string, userId: string }} input */
    mutationFn: ({ eventId, userId }) =>
      removeEventAttendee(client, { params: { eventId, userId } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: eventKeys.all() }),
  });
}

/** Rates the host: 1 to 5 stars and up to three tags. */
export function useRateHost() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ eventId: string, stars: number, tags: ('well_organised' | 'felt_safe' | 'felt_unsafe')[], note?: string }} input */
    mutationFn: ({ eventId, ...body }) => rateEventHost(client, { params: { eventId }, body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: eventKeys.all() }),
  });
}

/** Categories offered when reporting an event (the content-report categories that fit). */
export const EVENT_REPORT_REASONS = /** @type {const} */ ([
  { value: 'harassment', labelKey: 'events.report.harassment' },
  { value: 'inappropriate_content', labelKey: 'events.report.inappropriate' },
  { value: 'underage', labelKey: 'events.report.underage' },
  { value: 'scam', labelKey: 'events.report.scam' },
]);

/** Reports the event itself (context: event). `{ eventId, category, note? }`. */
export function useReportEvent() {
  const { client } = useServices();
  return useMutation({
    /** @param {{ eventId: string, category: string, note?: string }} input */
    mutationFn: ({ eventId, category, note }) =>
      reportContent(client, {
        body: /** @type {any} */ ({ targetType: 'event', targetId: eventId, category, note }),
      }),
  });
}

/** Reports the host or an attendee in the context of an event. */
export function useReportEventPerson() {
  const { client } = useServices();
  return useMutation({
    /** @param {{ targetId: string, reason: string, note?: string }} input */
    mutationFn: ({ targetId, reason, note }) =>
      reportUser(client, {
        body: /** @type {any} */ ({ targetId, context: 'event', reason, note }),
      }),
  });
}

/**
 * The i18n key (and values) that describe an event's cost. Money is display-only.
 * @param {{ kind: 'free' | 'at_venue' | 'upfront', amountInr: number | null }} cost
 * @returns {[string, Record<string, string | number>]}
 */
export function costText(cost) {
  if (cost.kind === 'upfront') return ['events.card.upfront', { amount: cost.amountInr ?? 0 }];
  return [cost.kind === 'at_venue' ? 'events.card.atVenue' : 'events.card.free', {}];
}

/** The status label key of one of my own events, or null for a live one. @param {string | undefined} status */
export function eventStatusKey(status) {
  switch (status) {
    case 'pending_moderation':
    case 'pending_approval':
      return 'events.card.statusPending';
    case 'rejected':
      return 'events.card.statusRejected';
    case 'changes_requested':
      return 'events.card.statusChanges';
    case 'cancelled':
      return 'events.card.statusCancelled';
    case 'disabled':
      return 'events.card.statusPaused';
    default:
      return null;
  }
}

/** Camel-case of a snake_case code, for i18n keys (`student_host` → `studentHost`). @param {string} code */
export const codeKey = (code) => code.replace(/_([a-z])/g, (_m, c) => c.toUpperCase());

/**
 * The text of "Share my plan": what, where (area and city only, never the address) and when.
 * @param {{ title: string, area: string, city: string, startsAt: string }} event
 * @param {(key: any, values?: Record<string, string | number>) => string} t
 */
export function sharePlanText(event, t) {
  return t('events.safety.shareText', {
    title: event.title,
    area: event.area,
    city: event.city,
    time: new Date(event.startsAt).toLocaleString(),
  });
}
