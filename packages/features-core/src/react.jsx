// @ts-check
import { getConfig, keys, logout } from '@vouch/api-client';
import { useQuery } from '@tanstack/react-query';
import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';

/**
 * @typedef {object} AppServices  What every screen may use, provided once at the app root.
 * @property {import('@vouch/api-client').ApiClient} client
 * @property {import('@vouch/api-client').Session} session
 * @property {import('./registry.js').FeatureRegistry} registry
 * @property {ReturnType<typeof import('./auth.js').createAuthFlow>} auth
 * @property {import('./analytics/index.js').Analytics} [analytics]  Defaults to no-op.
 * @property {import('./events/index.js').EventHub} [events]  Realtime server events.
 * @property {import('./onboarding/index.js').Prefs} [prefs]  Small non-personal key-value
 *   storage (web: localStorage; mobile: secure store). Defaults to memory.
 * @property {import('./photos/index.js').PhotoIo} [photoIo]  Platform image resize and upload.
 * @property {() => string} [newId]  Random UUIDs (mobile: expo-crypto).
 * @property {{ send: (m: { conversationId: string, body: string, clientMsgId?: string }) => Promise<unknown>, markRead: (conversationId: string, seq: number) => void }} [realtime]
 * @property {import('./push/index.js').PushPort} [push]  Mobile push notifications.
 */

const ServicesContext = createContext(/** @type {AppServices | null} */ (null));

/**
 * Provides the app's services (client, session, registry, auth flow). Server state itself
 * lives only in TanStack Query.
 * @param {{ services: AppServices, children: import('react').ReactNode }} props
 */
export function AppServicesProvider({ services, children }) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

/** @returns {AppServices} */
export function useServices() {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('useServices outside AppServicesProvider');
  return services;
}

/**
 * Signs this device out: the server revokes the session and (on the web) clears the refresh
 * cookie, then the local session ends. Ending only locally would leave the cookie, and the next
 * page load would sign straight back in. A failed call (offline) still ends the local session.
 * @param {Pick<AppServices, 'client' | 'session'>} services
 */
export async function signOutHere({ client, session }) {
  await logout(client, { body: {} }).catch(() => {});
  await session.end();
}

/**
 * Whether the user is signed in, re-rendering when the session changes.
 * @returns {{ signedIn: boolean, signOut: () => Promise<void> }}
 */
export function useSession() {
  const { session, client } = useServices();
  const signedIn = useSyncExternalStore(
    (onChange) => session.subscribe(onChange),
    () => session.accessToken() !== null,
    () => false,
  );
  return useMemo(
    () => ({ signedIn, signOut: () => signOutHere({ client, session }) }),
    [signedIn, session, client],
  );
}

/**
 * `GET /v1/config` (flags evaluated for the caller, versions, limits). Refetched when the
 * socket sends `config.changed` (realtime's cache adapter invalidates the key).
 */
export function useConfig() {
  const { client } = useServices();
  const { signedIn } = useSession();
  return useQuery({
    queryKey: [...keys.config(), signedIn],
    queryFn: () => getConfig(client),
    staleTime: 5 * 60 * 1000,
  });
}

/** The evaluated flags (empty until the config loads). @returns {Record<string, boolean>} */
export function useFlags() {
  return useConfig().data?.flags ?? {};
}

/**
 * Renders the items registered for a slot, filtered by the caller's flags. `render` receives
 * each item; the default renders `item.component` with `item.props`.
 * @param {{ name: (typeof import('./registry.js').SLOTS)[number], render?: (item: any) => import('react').ReactNode, fallback?: import('react').ReactNode }} props
 */
export function Slot({ name, render, fallback = null }) {
  const { registry } = useServices();
  const flags = useFlags();
  const items = registry.itemsFor(name, flags);
  if (items.length === 0) return <>{fallback}</>;
  return (
    <>
      {items.map((item) => {
        if (render) return <Fragment key={`${item.feature}:${item.id}`}>{render(item)}</Fragment>;
        const Component = item.component;
        return Component ? (
          <Component key={`${item.feature}:${item.id}`} {...(item.props ?? {})} />
        ) : null;
      })}
    </>
  );
}

/** The slot items as data (for tab bars and menus that lay items out themselves). */
export function useSlotItems(/** @type {(typeof import('./registry.js').SLOTS)[number]} */ name) {
  const { registry } = useServices();
  return registry.itemsFor(name, useFlags());
}

/**
 * Calls `handler` for one realtime server event (for example `match.new` for the match
 * screen). The latest handler is used without re-subscribing.
 * @param {string} event
 * @param {(payload: any) => void} handler
 */
export function useRealtimeEvent(event, handler) {
  const { events } = useServices();
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    if (!events) return undefined;
    return events.subscribe((name, payload) => {
      if (name === event) latest.current(payload);
    });
  }, [events, event]);
}
