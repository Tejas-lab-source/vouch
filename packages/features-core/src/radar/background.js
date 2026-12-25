// @ts-check
import { ApiError } from '@vouch/api-client';

/**
 * Phase 29 (ADR 0133): what the phone's background location task does with each batch of
 * locations the OS hands it. Pure (the platform task wires expo-location to it), so it is tested
 * without a device. Rules:
 * - only the newest fix of a batch is sent, never faster than `minIntervalMs`;
 * - the position goes straight to the server and is never logged, stored or kept here;
 * - an answer that means "Radar is not on for you" (off, past its 12 hours, restricted, no
 *   consent, signed out, feature off) stops the task for good, until Radar is turned on again;
 * - anything else (no network, too soon, low accuracy) is ignored: the next fix tries again.
 */

/** Server answers after which the background task must stop. */
export const RADAR_STOP_CODES = new Set([
  'RADAR_NOT_ACTIVE',
  'FEATURE_RESTRICTED',
  'FEATURE_DISABLED',
  'CONSENT_REQUIRED',
  'RADAR_VISIBILITY_REQUIRED',
  'UNAUTHENTICATED',
  'REFRESH_TOKEN_INVALID',
  'SIGNED_IN_ELSEWHERE',
  'ACCOUNT_BANNED',
  'FORBIDDEN',
]);

/** The server accepts a position every 45 s; the task sends at most one per 50 s. */
export const RADAR_BACKGROUND_MIN_MS = 50_000;

/**
 * @typedef {{ coords: { latitude: number, longitude: number, accuracy?: number | null }, timestamp?: number }} OsLocation
 */

/**
 * @param {{
 *   send: (position: { lat: number, lng: number, accuracyM: number }) => Promise<unknown>,
 *   stop: () => Promise<unknown>,
 *   now?: () => number,
 *   minIntervalMs?: number,
 * }} options
 */
export function createRadarBackgroundSender({
  send,
  stop,
  now = Date.now,
  minIntervalMs = RADAR_BACKGROUND_MIN_MS,
}) {
  let lastSentAt = -Infinity;
  let busy = false;
  return {
    /**
     * Handles one task invocation.
     * @param {{ locations?: OsLocation[] } | undefined} data
     * @returns {Promise<'sent' | 'skipped' | 'stopped' | 'failed'>}
     */
    async handle(data) {
      const locations = data?.locations ?? [];
      const latest = locations.reduce(
        (/** @type {OsLocation | null} */ best, l) =>
          best === null || (l.timestamp ?? 0) >= (best.timestamp ?? 0) ? l : best,
        null,
      );
      if (!latest || busy || now() - lastSentAt < minIntervalMs) return 'skipped';
      busy = true;
      lastSentAt = now();
      try {
        await send({
          lat: latest.coords.latitude,
          lng: latest.coords.longitude,
          accuracyM: latest.coords.accuracy ?? 100_000,
        });
        return 'sent';
      } catch (error) {
        if (error instanceof ApiError && RADAR_STOP_CODES.has(error.code)) {
          await stop().catch(() => {});
          return 'stopped';
        }
        return 'failed';
      } finally {
        busy = false;
      }
    },
  };
}
