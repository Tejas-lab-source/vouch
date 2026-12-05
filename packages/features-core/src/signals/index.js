// @ts-check
import { postDiscoverySignals } from '@vouch/api-client';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFlags, useServices } from '../react.jsx';

/** The flag that switches signals off for everyone (`GET /v1/config`, owner decision D5). */
export const TRACKING_FLAG = 'recs.tracking';
/** A batch is sent every few seconds, and at most this many at a time (the contract's limit). */
export const FLUSH_MS = 5000;
export const BATCH_MAX = 20;
/** Keys already sent or queued are remembered, so a card is reported once per kind. */
const REMEMBER = 500;

/**
 * Time on a profile as a bucket, never as seconds: 1 under 2 s, 2 from 2 to 10 s, 3 over 10 s.
 * @param {number} ms @returns {1 | 2 | 3}
 */
export function dwellBucket(ms) {
  if (ms < 2000) return 1;
  return ms <= 10_000 ? 2 : 3;
}

/**
 * @typedef {{ targetId: string, kind: 'profile_open' | 'photos_viewed_3plus', dwell?: 1 | 2 | 3 }} Signal
 */

/**
 * A small buffer for signals (ADR 0055): each (card, kind) is queued once, a batch goes out
 * every few seconds and when the app goes to the background, and a failed send is dropped (a
 * lost signal costs nothing; a retry loop would). Nothing is kept on the device.
 * @param {{ send: (signals: Signal[]) => Promise<unknown>, enabled: () => boolean, intervalMs?: number, timers?: { set: (fn: () => void, ms: number) => any, clear: (id: any) => void } }} options
 */
export function createSignalBuffer({
  send,
  enabled,
  intervalMs = FLUSH_MS,
  timers = {
    // Wrapped: a browser's `setInterval` throws "Illegal invocation" when called as a method.
    set: (/** @type {() => void} */ fn, /** @type {number} */ ms) => setInterval(fn, ms),
    clear: (/** @type {any} */ id) => clearInterval(id),
  },
}) {
  /** @type {Signal[]} */
  let queue = [];
  /** @type {string[]} */
  let seen = [];
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;
  /** Sends are one after another, so a flush always waits for the one before it. */
  let chain = Promise.resolve();

  const run = async () => {
    while (queue.length > 0) {
      if (!enabled()) {
        queue = [];
        return;
      }
      const batch = queue.slice(0, BATCH_MAX);
      queue = queue.slice(BATCH_MAX);
      await send(batch).catch(() => {});
    }
  };
  const flush = () => {
    chain = chain.then(run);
    return chain;
  };

  return {
    /** @param {Signal} signal */
    add(signal) {
      if (!enabled()) return false;
      const key = `${signal.targetId}:${signal.kind}`;
      if (seen.includes(key)) return false;
      seen = [...seen, key].slice(-REMEMBER);
      queue.push(signal);
      if (queue.length >= BATCH_MAX) void flush();
      return true;
    },
    flush,
    pending: () => queue.length,
    start() {
      if (timer === null) timer = timers.set(() => void flush(), intervalMs);
    },
    stop() {
      if (timer !== null) timers.clear(timer);
      timer = null;
    },
  };
}

/** One buffer per API client, shared by every card on screen. */
const buffers = new WeakMap();

/**
 * Whether signals are on, and the way to report one. Off until the config says
 * `flags["recs.tracking"]` is true (a missing flag is off: nothing is sent before the config
 * loads, and nothing when the server switches tracking off).
 */
export function useDiscoverySignals() {
  const { client } = useServices();
  const flags = useFlags();
  const on = new Map(Object.entries(flags)).get(TRACKING_FLAG) === true;
  const onRef = useRef(on);
  onRef.current = on;
  const buffer = useMemo(() => {
    const existing = buffers.get(client);
    if (existing) return existing;
    const created = createSignalBuffer({
      enabled: () => onRef.current,
      send: (signals) => postDiscoverySignals(client, { body: { signals } }),
    });
    buffers.set(client, created);
    return created;
  }, [client]);
  useEffect(() => {
    if (!on) return undefined;
    buffer.start();
    return () => {
      void buffer.flush();
      buffer.stop();
    };
  }, [on, buffer]);
  return { enabled: on, flush: buffer.flush, buffer };
}

/**
 * Signals of one card in the deck: how long the full profile was open (a bucket), and whether
 * three or more of its photos were looked at. The card owner calls `opened` and `closed`; a card
 * that leaves while open reports on unmount.
 * @param {{ userId: string } | null} card
 * @param {boolean} [track]  False for a card that is not from the deck (nothing is sent).
 */
export function useCardSignals(card, track = true) {
  const { buffer, enabled } = useDiscoverySignals();
  const targetId = card?.userId ?? null;
  const openedAt = useRef(/** @type {number | null} */ (null));
  const photos = useRef(new Set());
  const active = enabled && track && targetId !== null;

  const closed = useCallback(() => {
    if (openedAt.current === null || !targetId || !active) return;
    buffer.add({
      targetId,
      kind: 'profile_open',
      dwell: dwellBucket(Date.now() - openedAt.current),
    });
    openedAt.current = null;
  }, [buffer, targetId, active]);
  const opened = useCallback(() => {
    if (active && openedAt.current === null) openedAt.current = Date.now();
  }, [active]);
  /** A detail photo that scrolled into view. */
  const photoSeen = useCallback(
    (/** @type {number} */ index) => {
      if (!active || !targetId) return;
      photos.current.add(index);
      if (photos.current.size === 3) buffer.add({ targetId, kind: 'photos_viewed_3plus' });
    },
    [buffer, targetId, active],
  );
  useEffect(() => closed, [closed]);
  return { opened, closed, photoSeen };
}
