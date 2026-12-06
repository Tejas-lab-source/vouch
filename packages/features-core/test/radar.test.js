// @ts-check
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  countdownText,
  createPingLoop,
  dotPosition,
  PositionError,
  radarErrorKind,
  radarViewState,
  RADAR_PING_MS,
} from '../src/index.js';

const POSITION = { lat: 12.9, lng: 77.5, accuracyM: 20 };

describe('the ping loop (Phase 18)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** @param {Partial<Parameters<typeof createPingLoop>[0]>} [extra] */
  function make(extra = {}) {
    const sent = /** @type {number[]} */ ([]);
    const loop = createPingLoop({
      readPosition: async () => POSITION,
      send: async () => void sent.push(Date.now()),
      ...extra,
    });
    return { loop, sent };
  }

  it('sends nothing until a session is active', async () => {
    const { loop, sent } = make();
    await vi.advanceTimersByTimeAsync(RADAR_PING_MS * 3);
    expect(sent).toHaveLength(0);
    loop.stop();
  });

  it('sends at once when the session starts, then never faster than the interval', async () => {
    const { loop, sent } = make();
    loop.setActive(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(RADAR_PING_MS - 1000);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(RADAR_PING_MS * 2);
    expect(sent).toHaveLength(4);
    const gaps = sent.slice(1).map((at, index) => at - (sent.at(index) ?? 0));
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(RADAR_PING_MS);
    loop.stop();
  });

  it('pauses in the background and resumes without sending faster than the interval', async () => {
    const { loop, sent } = make();
    loop.setActive(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(1);
    loop.setForeground(false);
    await vi.advanceTimersByTimeAsync(RADAR_PING_MS * 4);
    expect(sent).toHaveLength(1);
    // Back in the foreground long after the last ping: one at once.
    loop.setForeground(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(2);
    // Flicking the app away and back does not send again.
    loop.setForeground(false);
    loop.setForeground(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toHaveLength(2);
    loop.stop();
  });

  it('stops when the session ends, and never sends a position read after that', async () => {
    const { loop, sent } = make();
    loop.setActive(true);
    await vi.advanceTimersByTimeAsync(0);
    loop.setActive(false);
    await vi.advanceTimersByTimeAsync(RADAR_PING_MS * 3);
    expect(sent).toHaveLength(1);
    loop.stop();
  });

  it('a refused permission is reported once and ends the loop; other errors wait for the next turn', async () => {
    /** @type {unknown[]} */
    const errors = [];
    const denied = make({
      readPosition: async () => {
        throw new PositionError('denied');
      },
      onError: (e) => void errors.push(e),
    });
    denied.loop.setActive(true);
    await vi.advanceTimersByTimeAsync(RADAR_PING_MS * 3);
    expect(errors).toHaveLength(1);
    expect(radarErrorKind(errors[0])).toBe('denied');
    denied.loop.stop();

    /** @type {unknown[]} */
    const timeouts = [];
    const flaky = make({
      readPosition: async () => {
        throw new PositionError('unavailable');
      },
      onError: (e) => void timeouts.push(e),
    });
    flaky.loop.setActive(true);
    await vi.advanceTimersByTimeAsync(RADAR_PING_MS * 2 + 1000);
    expect(timeouts).toHaveLength(3);
    flaky.loop.stop();
  });
});

describe('what the Radar screen shows', () => {
  const base = {
    enabled: true,
    settings: { consent: true, visibility: 'all_students' },
    session: { state: 'visible' },
    nearby: { state: 'visible', cards: [{}] },
    errors: [],
    permission: /** @type {'granted'} */ ('granted'),
    loading: false,
  };
  const state = (/** @type {object} */ extra) => radarViewState({ ...base, ...extra });

  it('walks the first-use steps in order', () => {
    expect(state({ enabled: false })).toBe('disabled');
    expect(state({ settings: undefined, loading: true })).toBe('loading');
    expect(state({ settings: { consent: false, visibility: null } })).toBe('consent');
    expect(state({ settings: { consent: true, visibility: null } })).toBe('visibility');
    expect(state({ settings: { consent: true, visibility: 'nobody' } })).toBe('visibility');
    expect(state({ permission: 'denied' })).toBe('permission');
    expect(state({ session: { state: 'off' } })).toBe('off');
  });

  it('shows hidden and restricted generically', () => {
    expect(state({ session: { state: 'hidden' }, nearby: { state: 'hidden', cards: [] } })).toBe(
      'hidden',
    );
    expect(state({ errors: ['restricted'] })).toBe('restricted');
  });

  it('shows empty, ready, accuracy, offline and error', () => {
    expect(state({ nearby: { state: 'visible', cards: [] } })).toBe('empty');
    expect(state({})).toBe('ready');
    expect(state({ errors: ['accuracy'] })).toBe('accuracy');
    expect(state({ errors: ['offline'] })).toBe('offline');
    expect(state({ errors: ['unavailable'] })).toBe('error');
  });

  it('maps API errors to kinds', () => {
    expect(radarErrorKind({ code: 'FEATURE_RESTRICTED' })).toBe('restricted');
    expect(radarErrorKind({ code: 'RADAR_ACCURACY_TOO_LOW' })).toBe('accuracy');
    expect(radarErrorKind(new TypeError('fetch failed'))).toBe('offline');
    expect(radarErrorKind({ code: 'INTERNAL' })).toBe('error');
  });
});

describe('geometry and the countdown', () => {
  it('puts a dot on its own ring at the server angle, inside the disc', () => {
    for (const band of /** @type {const} */ (['very_close', 'nearby', 'around'])) {
      for (const angle of [0, 90, 180, 270, 359]) {
        const { x, y } = dotPosition(band, angle);
        expect(Math.hypot(x, y)).toBeLessThan(1);
      }
    }
    const inner = dotPosition('very_close', 45);
    const outer = dotPosition('around', 45);
    expect(Math.hypot(inner.x, inner.y)).toBeLessThan(Math.hypot(outer.x, outer.y));
    expect(dotPosition('around', 0).y).toBeLessThan(0);
  });

  it('formats a countdown', () => {
    expect(countdownText(61_000)).toBe('01:01');
    expect(countdownText(0)).toBe('00:00');
    expect(countdownText(-5)).toBe('00:00');
  });
});
