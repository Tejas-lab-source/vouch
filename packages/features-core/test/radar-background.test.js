// @ts-check
import { ApiError } from '@vouch/api-client';
import { describe, expect, it, vi } from 'vitest';
import {
  createRadarBackgroundSender,
  RADAR_BACKGROUND_MIN_MS,
  RADAR_STOP_CODES,
} from '../src/index.js';

/** @param {number} latitude @param {number} timestamp */
const fix = (latitude, timestamp, accuracy = 20) => ({
  coords: { latitude, longitude: 77.5946, accuracy },
  timestamp,
});

/** @param {string} code */
const apiError = (code) => new ApiError({ code, message: 'x', status: 409, requestId: 'r' });

describe('radar background sender (Phase 29, ADR 0133)', () => {
  it('sends only the newest fix of a batch, as lat/lng/accuracy and nothing else', async () => {
    const send = vi.fn(async () => ({}));
    const sender = createRadarBackgroundSender({ send, stop: vi.fn(async () => {}) });
    expect(await sender.handle({ locations: [fix(12.1, 1), fix(12.3, 3), fix(12.2, 2)] })).toBe(
      'sent',
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ lat: 12.3, lng: 77.5946, accuracyM: 20 });
  });

  it('never sends faster than the minimum interval; an empty batch sends nothing', async () => {
    let now = 1_000_000;
    const send = vi.fn(async () => ({}));
    const sender = createRadarBackgroundSender({ send, stop: async () => {}, now: () => now });
    expect(await sender.handle({ locations: [] })).toBe('skipped');
    expect(await sender.handle(undefined)).toBe('skipped');
    expect(await sender.handle({ locations: [fix(12, 1)] })).toBe('sent');
    now += RADAR_BACKGROUND_MIN_MS - 1;
    expect(await sender.handle({ locations: [fix(12, 2)] })).toBe('skipped');
    now += 1;
    expect(await sender.handle({ locations: [fix(12, 3)] })).toBe('sent');
    expect(send).toHaveBeenCalledTimes(2);
    expect(RADAR_BACKGROUND_MIN_MS).toBeGreaterThanOrEqual(45_000);
  });

  it('"Radar is not on for you" stops the task; other failures do not', async () => {
    let now = 0;
    const stop = vi.fn(async () => {});
    /** @type {unknown} */
    let failure = apiError('RADAR_NOT_ACTIVE');
    const send = vi.fn(async () => {
      throw failure;
    });
    const sender = createRadarBackgroundSender({ send, stop, now: () => now });
    expect(await sender.handle({ locations: [fix(12, 1)] })).toBe('stopped');
    expect(stop).toHaveBeenCalledTimes(1);
    for (const passing of ['RADAR_ACCURACY_TOO_LOW', 'RATE_LIMITED', 'INTERNAL']) {
      failure = apiError(passing);
      now += RADAR_BACKGROUND_MIN_MS;
      expect(await sender.handle({ locations: [fix(12, now)] })).toBe('failed');
    }
    failure = new TypeError('Network request failed');
    now += RADAR_BACKGROUND_MIN_MS;
    expect(await sender.handle({ locations: [fix(12, now)] })).toBe('failed');
    expect(stop).toHaveBeenCalledTimes(1);
    for (const code of ['FEATURE_RESTRICTED', 'CONSENT_REQUIRED', 'UNAUTHENTICATED']) {
      expect(RADAR_STOP_CODES.has(code)).toBe(true);
    }
  });

  it('a slow call is never overlapped by a second one', async () => {
    let now = 0;
    /** @type {(value?: unknown) => void} */
    let release = () => {};
    const send = vi.fn(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const sender = createRadarBackgroundSender({ send, stop: async () => {}, now: () => now });
    const first = sender.handle({ locations: [fix(12, 1)] });
    now += RADAR_BACKGROUND_MIN_MS * 2;
    expect(await sender.handle({ locations: [fix(12, 2)] })).toBe('skipped');
    release();
    expect(await first).toBe('sent');
    expect(send).toHaveBeenCalledTimes(1);
  });
});
