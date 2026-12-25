// @ts-check
import {
  createPrivateZone,
  deletePrivateZone,
  disableRadarPresence,
  enableRadarPresence,
  getRadarMap,
  getRadarNearby,
  getRadarPresence,
  getRadarSession,
  getRadarSettings,
  giveRadarConsent,
  listPrivateZones,
  listRadarLikes,
  putRadarSettings,
  searchRadar,
  sendRadarPosition,
  startRadarSession,
  stopRadarSession,
  swipeRadar,
  waveAtRadarCard,
  withdrawRadarConsent,
} from '@vouch/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFlags, useServices } from '../react.jsx';

/**
 * Vouch Radar for web and mobile (Phase 18, ADRs 0064 to 0071). The server decides who may be
 * shown; these hooks only carry its answers. Three rules hold everywhere here:
 * - a raw position is never kept: it goes from the phone to the server in one call and is never
 *   put in the query cache, a mutation, a log or a monitoring event;
 * - positions are sent only while a session is on, the screen is open and the app is in the
 *   foreground, and never faster than the server's interval;
 * - nothing finer than a band is shown (no distance, number or arrow); Phase 29's campus map
 *   shows only how busy staff-named areas are, never a person.
 */

/** The flag that shows the Radar tab (`GET /v1/config` → `flags["radar.v1"]`). */
export const RADAR_FLAG = 'radar.v1';

/**
 * Phase 29: the server accepts one position per 45 s; the open screen sends one a minute (the
 * phone's background task has its own pace, `RADAR_BACKGROUND_MIN_MS`).
 */
export const RADAR_PING_MS = 60_000;

/** The rings, innermost first. */
export const RADAR_BANDS = /** @type {const} */ ([
  { band: 'very_close', labelKey: 'radar.band.veryClose', radius: 0.3 },
  { band: 'nearby', labelKey: 'radar.band.nearby', radius: 0.62 },
  { band: 'around', labelKey: 'radar.band.around', radius: 0.92 },
]);

/** The query keys of Radar. */
export const radarKeys = Object.freeze({
  all: /** @type {const} */ (['vouch', 'radar']),
  settings: () => /** @type {const} */ (['vouch', 'radar', 'settings']),
  session: () => /** @type {const} */ (['vouch', 'radar', 'session']),
  presence: () => /** @type {const} */ (['vouch', 'radar', 'presence']),
  nearby: () => /** @type {const} */ (['vouch', 'radar', 'nearby']),
  zones: () => /** @type {const} */ (['vouch', 'radar', 'zones']),
  // Phase 29
  map: () => /** @type {const} */ (['vouch', 'radar', 'map']),
  likes: () => /** @type {const} */ (['vouch', 'radar', 'likes']),
});

/** Whether Radar is on for me. */
export function useRadarEnabled() {
  return new Map(Object.entries(useFlags())).get(RADAR_FLAG) === true;
}

/**
 * What kind of problem an error is, for the screen to explain it. Restricted and "hidden" never
 * say why (owner decision).
 * @param {unknown} error
 * @returns {'restricted' | 'disabled' | 'consent' | 'visibility' | 'accuracy' | 'inactive' | 'denied' | 'unavailable' | 'insecure' | 'offline' | 'error'}
 */
export function radarErrorKind(error) {
  if (error instanceof PositionError) return error.kind;
  const code = /** @type {{ code?: string } | null} */ (error)?.code;
  switch (code) {
    case 'FEATURE_RESTRICTED':
      return 'restricted';
    case 'FEATURE_DISABLED':
      return 'disabled';
    case 'CONSENT_REQUIRED':
      return 'consent';
    case 'RADAR_VISIBILITY_REQUIRED':
      return 'visibility';
    case 'RADAR_ACCURACY_TOO_LOW':
      return 'accuracy';
    case 'RADAR_NOT_ACTIVE':
      return 'inactive';
    default:
      break;
  }
  return error instanceof TypeError || code === 'NETWORK_ERROR' ? 'offline' : 'error';
}

/** A position that could not be read. `kind` is what the screen explains. */
export class PositionError extends Error {
  /** @param {'denied' | 'unavailable' | 'insecure'} kind */
  constructor(kind) {
    super(kind);
    this.name = 'PositionError';
    this.kind = kind;
  }
}

// --- Settings, consent and zones ------------------------------------------------------------

/** My Radar choices. `data.consent` is whether the current consent text is accepted. */
export function useRadarSettings({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: radarKeys.settings(),
    queryFn: () => getRadarSettings(client),
    enabled,
    retry: false,
  });
}

/** Chooses who sees me (`matches_only`, `all_students` or `nobody`). */
export function useUpdateRadarSettings() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {'nobody' | 'matches_only' | 'all_students'} visibility */
    mutationFn: (visibility) => putRadarSettings(client, { body: { visibility } }),
    onSuccess: (settings) => {
      queryClient.setQueryData(radarKeys.settings(), settings);
      void queryClient.invalidateQueries({ queryKey: radarKeys.session() });
      void queryClient.invalidateQueries({ queryKey: radarKeys.nearby() });
    },
  });
}

/** Agree to the Radar text the server expects, or withdraw (which ends Radar and deletes its data). */
export function useRadarConsent() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: radarKeys.all });
  const give = useMutation({
    /** @param {string} textVersion */
    mutationFn: (textVersion) => giveRadarConsent(client, { body: { textVersion } }),
    onSuccess: refresh,
  });
  const withdraw = useMutation({
    mutationFn: () => withdrawRadarConsent(client),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: radarKeys.nearby() });
      return refresh();
    },
  });
  return { give, withdraw };
}

/** My private places (ids only). */
export function usePrivateZones({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: radarKeys.zones(),
    queryFn: () => listPrivateZones(client),
    enabled,
    retry: false,
  });
}

/** @returns {string} */
const randomUuid = () => {
  const bytes = new Uint8Array(16);
  /** @type {any} */ (globalThis).crypto.getRandomValues(bytes);
  // A UUIDv7-shaped id: 48 bits of time, then random.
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
 * Marks the place I am at as private. The position is read, sent once and forgotten: it is
 * never put in a mutation, a cache or a log.
 */
export function useCreatePrivateZone() {
  const { client, newId } = useServices();
  const queryClient = useQueryClient();
  return useCallback(
    /** @param {() => Promise<{ lat: number, lng: number, accuracyM: number }>} readPosition */
    async (readPosition) => {
      const position = await readPosition();
      const zone = await createPrivateZone(client, {
        params: { zoneId: (newId ?? randomUuid)() },
        body: position,
      });
      await queryClient.invalidateQueries({ queryKey: radarKeys.zones() });
      await queryClient.invalidateQueries({ queryKey: radarKeys.settings() });
      return zone;
    },
    [client, newId, queryClient],
  );
}

/** Forgets a private place. */
export function useDeletePrivateZone() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {string} zoneId */
    mutationFn: (zoneId) => deletePrivateZone(client, { params: { zoneId } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: radarKeys.zones() });
      void queryClient.invalidateQueries({ queryKey: radarKeys.settings() });
    },
  });
}

// --- Presence (Phase 29, ADR 0132) ---------------------------------------------------------

/**
 * Radar ON or OFF, when it switches itself off, and whether I am on the map now
 * (`waiting | visible | hidden`). Polled gently while on.
 * @param {{ enabled?: boolean }} [options]
 */
export function useRadarPresence({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: radarKeys.presence(),
    queryFn: () => getRadarPresence(client),
    enabled,
    retry: false,
    refetchInterval: (query) => (query.state.data?.on ? 60_000 : false),
  });
}

/**
 * Turns Radar on (or renews its 12 hours) and off. Off is immediate on the server; the caller
 * also stops the phone's background task. A read still in flight must not land after these.
 */
export function useRadarPresenceActions() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  const set = async (/** @type {unknown} */ presence) => {
    await queryClient.cancelQueries({ queryKey: radarKeys.presence() });
    queryClient.setQueryData(radarKeys.presence(), presence);
    void queryClient.invalidateQueries({ queryKey: radarKeys.session() });
    void queryClient.invalidateQueries({ queryKey: radarKeys.nearby() });
  };
  const on = useMutation({
    mutationFn: () => enableRadarPresence(client, { body: {} }),
    onSuccess: set,
  });
  const off = useMutation({
    mutationFn: () => disableRadarPresence(client),
    onSuccess: (presence) => {
      queryClient.removeQueries({ queryKey: radarKeys.nearby() });
      return set(presence);
    },
  });
  return { on, off };
}

// --- Session and nearby ---------------------------------------------------------------------

/** My session: `off`, `visible` or `hidden`, and when it ends. Polled gently while on. */
export function useRadarSession({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: radarKeys.session(),
    queryFn: () => getRadarSession(client),
    enabled,
    retry: false,
    refetchInterval: (query) => (query.state.data?.state === 'off' ? false : 60_000),
  });
}

/** Starts a session (minutes are clamped by the server) and `stop` ends it at once ("Hide me now"). */
export function useRadarSessionActions() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  // A session read that is still in flight was answered before this start/stop, so it must not
  // land after it: an "off" that replaced a started session was never polled again ("Start
  // Radar" shown while Radar was on), and a stale "visible" undid "Hide me now" (Phase 27).
  const set = async (/** @type {unknown} */ session) => {
    await queryClient.cancelQueries({ queryKey: radarKeys.session() });
    queryClient.setQueryData(radarKeys.session(), session);
    void queryClient.invalidateQueries({ queryKey: radarKeys.nearby() });
  };
  const start = useMutation({
    /** @param {number | undefined} minutes */
    mutationFn: (minutes) => startRadarSession(client, { body: minutes ? { minutes } : {} }),
    onSuccess: set,
  });
  const stop = useMutation({
    mutationFn: () => stopRadarSession(client),
    onSuccess: (session) => {
      queryClient.removeQueries({ queryKey: radarKeys.nearby() });
      return set(session);
    },
  });
  return { start, stop };
}

/**
 * The people around me, in all bands at once (the screen filters by band). The server's answer
 * only changes at my next accepted position, so this polls once a minute at most.
 * @param {{ enabled?: boolean }} [options]
 */
export function useRadarNearby({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: radarKeys.nearby(),
    queryFn: () => getRadarNearby(client),
    enabled,
    retry: false,
    refetchInterval: 60_000,
    // Never keep another person's card around after the screen is gone.
    gcTime: 0,
  });
}

/** Waves at a card. The answer is always `ok`; the screen shows "Waved" at once. */
export function useWave() {
  const { client } = useServices();
  return useMutation({
    /** @param {string} targetId  The person's public id. */
    mutationFn: (targetId) => waveAtRadarCard(client, { body: { targetId } }),
  });
}

// --- The ping loop --------------------------------------------------------------------------

/**
 * Sends a position while (and only while) the session is active AND the app is in the
 * foreground, never sooner than `intervalMs` after the last one. Pure and timer-driven, so it is
 * tested without a screen.
 * @param {{
 *   readPosition: () => Promise<{ lat: number, lng: number, accuracyM: number }>,
 *   send: (position: { lat: number, lng: number, accuracyM: number }) => Promise<unknown>,
 *   onError?: (error: unknown) => void,
 *   intervalMs?: number,
 *   now?: () => number,
 *   setTimer?: (fn: () => void, ms: number) => unknown,
 *   clearTimer?: (handle: unknown) => void,
 * }} options
 */
export function createPingLoop({
  readPosition,
  send,
  onError = () => {},
  intervalMs = RADAR_PING_MS,
  now = Date.now,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (handle) => clearTimeout(/** @type {any} */ (handle)),
}) {
  let active = false;
  let foreground = true;
  let lastSentAt = -Infinity;
  let busy = false;
  let timer = /** @type {unknown} */ (null);
  let stopped = false;

  const running = () => active && foreground && !stopped;
  const cancel = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };
  const schedule = () => {
    cancel();
    if (!running()) return;
    const wait = Math.max(0, lastSentAt + intervalMs - now());
    timer = setTimer(() => void tick(), wait);
  };
  async function tick() {
    timer = null;
    if (!running() || busy) return;
    if (now() - lastSentAt < intervalMs) return schedule();
    busy = true;
    // Set before the call so a slow reading can never lead to a faster second one.
    lastSentAt = now();
    try {
      const position = await readPosition();
      if (running()) await send(position);
    } catch (error) {
      onError(error);
      // A refused permission will not fix itself by retrying.
      if (error instanceof PositionError && error.kind === 'denied') active = false;
    } finally {
      busy = false;
      schedule();
    }
  }
  return {
    /** @param {boolean} value */
    setActive(value) {
      active = value;
      if (value) void tick();
      else cancel();
    },
    /** @param {boolean} value */
    setForeground(value) {
      foreground = value;
      if (value) void tick();
      else cancel();
    },
    stop() {
      stopped = true;
      cancel();
    },
    lastSentAt: () => lastSentAt,
  };
}

/**
 * Keeps my position up to date while Radar is open. `foreground` is the platform's: web passes
 * the page visibility, mobile the AppState.
 * @param {{
 *   active: boolean,
 *   readPosition: () => Promise<{ lat: number, lng: number, accuracyM: number }>,
 *   foreground: { get: () => boolean, subscribe: (listener: (visible: boolean) => void) => () => void },
 *   intervalMs?: number,
 * }} options
 * @returns {{ error: ReturnType<typeof radarErrorKind> | null, clearError: () => void }}
 */
export function useRadarPing({ active, readPosition, foreground, intervalMs }) {
  const { client } = useServices();
  const queryClient = useQueryClient();
  const [error, setError] = useState(
    /** @type {ReturnType<typeof radarErrorKind> | null} */ (null),
  );
  const loop = useRef(/** @type {ReturnType<typeof createPingLoop> | null} */ (null));
  const read = useRef(readPosition);
  read.current = readPosition;

  useEffect(() => {
    const instance = createPingLoop({
      readPosition: () => read.current(),
      send: async (position) => {
        // Not a mutation: nothing may keep the position (cache, devtools, error reports).
        const session = await sendRadarPosition(client, { body: position });
        queryClient.setQueryData(radarKeys.session(), session);
        setError(null);
        // Phase 29: the first accepted position moves presence from `waiting` to `visible`.
        void queryClient.invalidateQueries({ queryKey: radarKeys.presence() });
        await queryClient.invalidateQueries({ queryKey: radarKeys.nearby() });
      },
      onError: (e) => setError(radarErrorKind(e)),
      ...(intervalMs ? { intervalMs } : {}),
    });
    loop.current = instance;
    instance.setForeground(foreground.get());
    const unsubscribe = foreground.subscribe((visible) => instance.setForeground(visible));
    return () => {
      unsubscribe();
      instance.stop();
      loop.current = null;
    };
  }, [client, queryClient, foreground, intervalMs]);

  useEffect(() => {
    loop.current?.setActive(active);
  }, [active]);

  return { error, clearError: () => setError(null) };
}

// --- Onboarding -----------------------------------------------------------------------------

/**
 * The first-use sequence (owner flow): the person has read the explainer, chosen who sees them
 * and allowed location; now consent is recorded, the choice saved, the optional private place
 * marked (reading the position only now), and the session started.
 * @returns {(input: {
 *   consentVersion: string,
 *   visibility: 'matches_only' | 'all_students',
 *   markZone: boolean,
 *   readPosition: () => Promise<{ lat: number, lng: number, accuracyM: number }>,
 *   minutes?: number,
 *   presence?: boolean,
 * }) => Promise<{ zone: 'marked' | 'skipped' | 'failed' }>}
 */
export function useRadarOnboarding() {
  const consent = useRadarConsent();
  const settings = useUpdateRadarSettings();
  const markZone = useCreatePrivateZone();
  const { start } = useRadarSessionActions();
  // Phase 29: Radar 2.0 screens turn Radar ON (presence, up to 12 hours) instead.
  const { on } = useRadarPresenceActions();
  return useCallback(
    async ({ consentVersion, visibility, markZone: wantZone, readPosition, minutes, presence }) => {
      await consent.give.mutateAsync(consentVersion);
      await settings.mutateAsync(visibility);
      /** @type {'marked' | 'skipped' | 'failed'} */
      let zone = 'skipped';
      if (wantZone) {
        zone = await markZone(readPosition).then(
          () => 'marked',
          () => 'failed',
        );
      }
      if (presence) await on.mutateAsync();
      else await start.mutateAsync(minutes);
      return { zone };
    },
    [consent.give, settings, markZone, start, on],
  );
}

// --- What to show ---------------------------------------------------------------------------

/**
 * The one state the Radar screen is in. Hidden covers a private place, a limit and a pending
 * review alike (it never says which); restricted is generic.
 * @param {{
 *   enabled: boolean,
 *   settings: { consent?: boolean, visibility?: string | null } | undefined,
 *   session: { state?: string } | undefined,
 *   nearby: { state?: string, cards?: unknown[] } | undefined,
 *   errors: Array<ReturnType<typeof radarErrorKind> | null | undefined>,
 *   permission: 'unknown' | 'granted' | 'denied',
 *   loading: boolean,
 * }} input
 * @returns {'disabled' | 'loading' | 'restricted' | 'consent' | 'visibility' | 'permission' | 'offline' | 'error' | 'off' | 'accuracy' | 'hidden' | 'empty' | 'ready'}
 */
export function radarViewState({
  enabled,
  settings,
  session,
  nearby,
  errors,
  permission,
  loading,
}) {
  if (!enabled) return 'disabled';
  const kinds = new Set(errors.filter(Boolean));
  if (kinds.has('restricted')) return 'restricted';
  if (kinds.has('disabled')) return 'disabled';
  if (loading || !settings) return kinds.has('offline') ? 'offline' : 'loading';
  if (!settings.consent) return 'consent';
  if (!settings.visibility || settings.visibility === 'nobody') return 'visibility';
  if (kinds.has('denied') || permission === 'denied') return 'permission';
  if (session?.state === undefined || session.state === 'off') return 'off';
  if (kinds.has('offline')) return 'offline';
  if (kinds.has('accuracy')) return 'accuracy';
  if (kinds.has('error') || kinds.has('unavailable') || kinds.has('insecure')) return 'error';
  if (session.state === 'hidden' || nearby?.state === 'hidden') return 'hidden';
  return (nearby?.cards?.length ?? 0) === 0 ? 'empty' : 'ready';
}

/**
 * Where a dot goes inside its ring: the ring's radius and the server's angle (degrees, 0 = up).
 * Pure geometry on a unit disc; the angle is random-looking and says nothing about direction.
 * @param {'very_close' | 'nearby' | 'around'} band @param {number} angle
 * @returns {{ x: number, y: number }}  Centre-based, in -1..1.
 */
export function dotPosition(band, angle) {
  const radius = RADAR_BANDS.find((b) => b.band === band)?.radius ?? 0.92;
  const radians = (angle * Math.PI) / 180;
  return { x: Math.sin(radians) * radius, y: -Math.cos(radians) * radius };
}

/** "mm:ss" for the countdown. @param {number} ms */
export function countdownText(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** A ticking "time left" for a session end, once a second while it is on. @param {string | null | undefined} endsAt */
export function useCountdown(endsAt) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [endsAt]);
  return endsAt ? Math.max(0, new Date(endsAt).getTime() - now) : 0;
}

// --- Radar 2.0 (Phase 29, ADRs 0132 to 0137) -------------------------------------------------

/**
 * Start Searching: one explicit search from where the phone last was. The answer is kept by the
 * screen only (never in the query cache), so another person's card is gone with the screen.
 */
export function useRadarSearch() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => searchRadar(client, { body: {} }),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: radarKeys.presence() }),
  });
}

/**
 * Like or Pass someone from the latest search, or answer someone who liked me on Radar. The
 * server drops anything else with the same answer; `matched` with an id opens the chat.
 */
export function useRadarSwipe() {
  const { client, newId } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ targetId: string, direction: 'like' | 'pass' }} input */
    mutationFn: ({ targetId, direction }) =>
      swipeRadar(client, {
        body: { swipeId: (newId ?? randomUuid)(), targetId, direction },
      }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: radarKeys.likes() });
      if (result.matched) void queryClient.invalidateQueries({ queryKey: ['vouch', 'matches'] });
    },
  });
}

/**
 * How busy the named areas of my campus are: a level per area, never a count or a person. The
 * server refreshes it every few minutes, so this polls no faster.
 * @param {{ enabled?: boolean }} [options]
 */
export function useRadarMap({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: radarKeys.map(),
    queryFn: () => getRadarMap(client),
    enabled,
    retry: false,
    refetchInterval: 300_000,
    staleTime: 60_000,
  });
}

/**
 * People who liked me on Radar and I have not answered, newest first (an infinite list). No time
 * or place is ever shown.
 * @param {{ enabled?: boolean, pageSize?: number }} [options]
 */
export function useRadarLikes({ enabled = true, pageSize = 20 } = {}) {
  const { client } = useServices();
  const query = useInfiniteQuery({
    queryKey: radarKeys.likes(),
    initialPageParam: /** @type {string | undefined} */ (undefined),
    queryFn: ({ pageParam }) =>
      listRadarLikes(client, {
        query: { limit: pageSize, ...(pageParam ? { cursor: pageParam } : {}) },
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
    retry: false,
  });
  /** @type {Array<{ card: any }>} */
  const likes = query.data?.pages.flatMap((page) => page.items) ?? [];
  return { ...query, likes };
}

/**
 * The one state the Radar 2.0 home is in, from presence (ON/OFF and whether I am on the map).
 * Hidden covers a private place and anything the server will not explain.
 * @param {{
 *   enabled: boolean,
 *   settings: { consent?: boolean, visibility?: string | null } | undefined,
 *   presence: { on?: boolean, live?: string | null } | undefined,
 *   errors: Array<ReturnType<typeof radarErrorKind> | null | undefined>,
 *   permission: 'unknown' | 'granted' | 'denied',
 *   loading: boolean,
 * }} input
 * @returns {'disabled' | 'loading' | 'restricted' | 'consent' | 'visibility' | 'permission' | 'off' | 'offline' | 'accuracy' | 'error' | 'waiting' | 'hidden' | 'on'}
 */
export function radarHomeState({ enabled, settings, presence, errors, permission, loading }) {
  if (!enabled) return 'disabled';
  const kinds = new Set(errors.filter(Boolean));
  if (kinds.has('restricted')) return 'restricted';
  if (kinds.has('disabled')) return 'disabled';
  if (loading || !settings) return kinds.has('offline') ? 'offline' : 'loading';
  if (!settings.consent) return 'consent';
  if (!settings.visibility || settings.visibility === 'nobody') return 'visibility';
  if (kinds.has('denied') || permission === 'denied') return 'permission';
  if (!presence?.on) return 'off';
  if (kinds.has('offline')) return 'offline';
  if (kinds.has('accuracy')) return 'accuracy';
  if (kinds.has('error') || kinds.has('unavailable') || kinds.has('insecure')) return 'error';
  if (presence.live === 'hidden') return 'hidden';
  if (presence.live !== 'visible') return 'waiting';
  return 'on';
}

/**
 * What the search part of the screen shows.
 * @param {{ isPending: boolean, data?: { state: string, cards: unknown[] } }} search
 * @returns {'idle' | 'searching' | 'waiting' | 'hidden' | 'empty' | 'results'}
 */
export function radarSearchState(search) {
  if (search.isPending) return 'searching';
  if (!search.data) return 'idle';
  if (search.data.state === 'hidden') return 'hidden';
  if (search.data.state === 'waiting') return 'waiting';
  return search.data.cards.length === 0 ? 'empty' : 'results';
}

/**
 * The cards still to answer, in the server's order: not answered here and not already matched.
 * @template {{ card: { userId: string }, relation?: string }} T
 * @param {readonly T[]} cards @param {ReadonlySet<string>} answered
 * @returns {T[]}
 */
export function radarDeck(cards, answered) {
  return cards.filter((c) => c.relation !== 'matched' && !answered.has(c.card.userId));
}

/** "Turns off in …": whole hours and minutes left. @param {number} ms */
export function presenceLeft(ms) {
  const minutes = Math.max(0, Math.ceil(ms / 60_000));
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

const GEOHASH = '0123456789bcdefghjkmnpqrstuvwxyz';

/**
 * The bounding box of a geohash cell (the public, staff-named area cells only; never a person).
 * @param {string} hash
 * @returns {{ south: number, north: number, west: number, east: number } | null}
 */
export function geohashBox(hash) {
  let south = -90;
  let north = 90;
  let west = -180;
  let east = 180;
  let even = true;
  for (const char of hash) {
    const value = GEOHASH.indexOf(char);
    if (value < 0) return null;
    for (let bit = 4; bit >= 0; bit -= 1) {
      const on = ((value >> bit) & 1) === 1;
      if (even) {
        const mid = (west + east) / 2;
        if (on) west = mid;
        else east = mid;
      } else {
        const mid = (south + north) / 2;
        if (on) south = mid;
        else north = mid;
      }
      even = !even;
    }
  }
  return { south, north, west, east };
}

/**
 * A schematic campus map (ADR 0135): each area's cells as rectangles in a `width` × `height`
 * box (north up), scaled to fit together. Only staff-named areas and their levels go in; the
 * person's own position is never drawn.
 * @param {ReadonlyArray<{ id: string, name: string, cells: readonly string[], activity: 'busy' | 'very_busy' | null }>} areas
 * @param {{ width?: number, height?: number, pad?: number }} [box]
 */
export function campusMapLayout(areas, { width = 320, height = 240, pad = 8 } = {}) {
  const boxes = areas.map((area) => ({
    area,
    cells: area.cells.map(geohashBox).filter((b) => b !== null),
  }));
  const all = boxes.flatMap((b) => b.cells);
  if (all.length === 0) return { width, height, shapes: [] };
  const south = Math.min(...all.map((b) => b.south));
  const north = Math.max(...all.map((b) => b.north));
  const west = Math.min(...all.map((b) => b.west));
  const east = Math.max(...all.map((b) => b.east));
  // Longitude degrees are shorter away from the equator; keep shapes in proportion.
  const squeeze = Math.cos((((south + north) / 2) * Math.PI) / 180);
  const spanX = Math.max((east - west) * squeeze, 1e-9);
  const spanY = Math.max(north - south, 1e-9);
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY);
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;
  const shapes = boxes
    .filter((b) => b.cells.length > 0)
    .map(({ area, cells }) => {
      const rects = cells.map((c) => ({
        x: offsetX + (c.west - west) * squeeze * scale,
        y: offsetY + (north - c.north) * scale,
        w: (c.east - c.west) * squeeze * scale,
        h: (c.north - c.south) * scale,
      }));
      const minX = Math.min(...rects.map((r) => r.x));
      const maxX = Math.max(...rects.map((r) => r.x + r.w));
      const minY = Math.min(...rects.map((r) => r.y));
      const maxY = Math.max(...rects.map((r) => r.y + r.h));
      return {
        id: area.id,
        name: area.name,
        activity: area.activity,
        rects,
        label: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
      };
    });
  return { width, height, shapes };
}

export {
  createRadarBackgroundSender,
  RADAR_BACKGROUND_MIN_MS,
  RADAR_STOP_CODES,
} from './background.js';
