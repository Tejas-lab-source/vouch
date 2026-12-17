// @ts-check
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useRadarOnboarding, useRadarSession, useRadarSessionActions } from '../src/index.js';
import { fakeApi, wrapper } from './support.jsx';

const OFF = { state: 'off', endsAt: null, visibility: 'all_students' };
const ON = { state: 'visible', endsAt: '2026-12-17T12:00:00.000Z', visibility: 'all_students' };
const SETTINGS = {
  visibility: 'all_students',
  consent: true,
  consentVersion: 'v1',
  privateZones: 0,
  privateZonesMax: 3,
  zonesNeedRefresh: false,
  sessionMinutesDefault: 60,
  sessionMinutesMax: 240,
};

/**
 * Phase 27 (flaky e2e "Hide me now"): consent and the visibility choice invalidate the session
 * query, so a GET /v1/radar/session is in flight while the session is started. If that GET was
 * answered before the start committed but arrives after the start's answer, it used to overwrite
 * the started session with "off" — and an "off" session is never polled again, so the screen kept
 * showing "Start Radar" while Radar was on.
 */
describe('Radar session state after starting (Phase 27)', () => {
  /** A GET that is answered "off" only after the start has been answered. */
  function slowStaleGet() {
    /** @type {() => void} */
    let releaseGets = () => {};
    const started = new Promise((resolve) => {
      releaseGets = () => resolve(undefined);
    });
    let chosen = false;
    const api = fakeApi({
      'GET /v1/radar/session': async () => {
        // Asked after the visibility choice: answered (as of before the start) only late.
        if (chosen) await started;
        return [200, OFF];
      },
      'GET /v1/me/radar-settings': () => [200, SETTINGS],
      'POST /v1/me/consents/radar': () => [200, { radarConsent: true, textVersion: 'v1' }],
      'PUT /v1/me/radar-settings': () => {
        chosen = true;
        return [200, SETTINGS];
      },
      'POST /v1/radar/session': async () => {
        setTimeout(releaseGets, 5);
        return [200, ON];
      },
      'GET /v1/radar/nearby': () => [200, { state: 'visible', cards: [] }],
    });
    return api;
  }

  it('a stale "off" answer in flight never replaces the session that was just started', async () => {
    const api = slowStaleGet();
    const { result } = renderHook(
      () => ({ session: useRadarSession(), onboard: useRadarOnboarding() }),
      { wrapper: wrapper(api).Wrapper },
    );
    await waitFor(() => expect(result.current.session.data?.state).toBe('off'));
    await act(async () => {
      await result.current.onboard({
        consentVersion: 'v1',
        visibility: 'all_students',
        markZone: false,
        readPosition: async () => ({ lat: 1, lng: 1, accuracyM: 10 }),
      });
    });
    // Let any request that was in flight settle.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(api.count('GET /v1/radar/session')).toBeGreaterThan(1);
    expect(result.current.session.data?.state).toBe('visible');
  });

  it('"Hide me now" also wins over a stale "visible" answer in flight', async () => {
    /** @type {() => void} */
    let release = () => {};
    const stopped = new Promise((resolve) => {
      release = () => resolve(undefined);
    });
    const api = fakeApi({
      'GET /v1/radar/session': async (_b, n) => {
        if (n > 0) await stopped;
        return [200, ON];
      },
      'DELETE /v1/radar/session': async () => {
        setTimeout(release, 5);
        return [200, OFF];
      },
      'GET /v1/radar/nearby': () => [200, { state: 'visible', cards: [] }],
    });
    const { result } = renderHook(
      () => ({ session: useRadarSession(), actions: useRadarSessionActions() }),
      { wrapper: wrapper(api).Wrapper },
    );
    await waitFor(() => expect(result.current.session.data?.state).toBe('visible'));
    await act(async () => {
      void result.current.session.refetch();
      await result.current.actions.stop.mutateAsync();
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(result.current.session.data?.state).toBe('off');
  });
});
