// @ts-check
import { describe, expect, it, vi } from 'vitest';

/** @type {Map<string, (body: any) => Promise<void>>} */
const tasks = new Map();
let started = true;
const stopLocationUpdatesAsync = vi.fn(async () => {
  started = false;
});
/** @type {((signedIn: boolean) => void)[]} */
const sessionListeners = [];
const send = vi.fn(async () => ({}));

vi.mock('expo-task-manager', () => ({
  isTaskDefined: (/** @type {string} */ name) => tasks.has(name),
  defineTask: (/** @type {string} */ name, /** @type {any} */ fn) => void tasks.set(name, fn),
}));
vi.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  ActivityType: { Other: 1 },
  hasStartedLocationUpdatesAsync: async () => started,
  stopLocationUpdatesAsync,
  startLocationUpdatesAsync: async () => {
    started = true;
  },
}));
vi.mock('@vouch/api-client', async (original) => ({
  .../** @type {any} */ (await original()),
  sendRadarPosition: (/** @type {any} */ _client, /** @type {any} */ input) => send(input),
}));
vi.mock('../src/app/services.js', () => ({
  getServices: () => ({
    client: {},
    session: { subscribe: (/** @type {any} */ fn) => void sessionListeners.push(fn) },
  }),
}));

await import('../src/app/radar-task.js');
const { RADAR_TASK } = await import('../src/shared/lib/radar-background.js');

describe('radar background task (Phase 29, ADR 0133)', () => {
  it('is defined at module scope and sends the newest position; an OS error sends nothing', async () => {
    const task = tasks.get(RADAR_TASK);
    expect(task).toBeTypeOf('function');
    await task?.({ data: undefined, error: { message: 'denied' } });
    expect(send).not.toHaveBeenCalled();
    await task?.({
      data: { locations: [{ coords: { latitude: 12.97, longitude: 77.59, accuracy: 25 } }] },
      error: null,
    });
    expect(send).toHaveBeenCalledWith({ body: { lat: 12.97, lng: 77.59, accuracyM: 25 } });
  });

  it('signing out stops the background updates', async () => {
    started = true;
    for (const listener of sessionListeners) listener(false);
    await vi.waitFor(() => expect(stopLocationUpdatesAsync).toHaveBeenCalled());
    expect(started).toBe(false);
  });
});
