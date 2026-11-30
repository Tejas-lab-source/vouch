// @ts-check
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useScreenshotWarning } from '../src/index.js';

/** A fake screenshot listener (expo-screen-capture's, on iOS). */
function fakeListener() {
  /** @type {Set<() => void>} */
  const listeners = new Set();
  /** @type {import('../src/safety/screenshot.js').ScreenshotSubscribe} */
  const subscribe = (onScreenshot) => {
    listeners.add(onScreenshot);
    return () => listeners.delete(onScreenshot);
  };
  const screenshot = () => act(() => listeners.forEach((l) => l()));
  return { subscribe, screenshot, listeners };
}

describe('screenshot warning (Phase 15A, iOS)', () => {
  it('appears after a screenshot, once per visit of the screen', () => {
    const shots = fakeListener();
    const { result, rerender } = renderHook(
      (visit) => useScreenshotWarning({ subscribe: shots.subscribe, visit }),
      {
        initialProps: 1,
      },
    );
    expect(result.current.visible).toBe(false);
    shots.screenshot();
    expect(result.current.visible).toBe(true);
    act(() => result.current.dismiss());
    expect(result.current.visible).toBe(false);
    // More screenshots in the same visit: not shown again.
    shots.screenshot();
    shots.screenshot();
    expect(result.current.visible).toBe(false);
    // The next visit of the screen shows it again after a screenshot.
    rerender(2);
    expect(result.current.visible).toBe(false);
    shots.screenshot();
    expect(result.current.visible).toBe(true);
  });

  it('tells nobody: no request is made and nothing is sent', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const shots = fakeListener();
    // No services provider: the hook cannot reach the API client at all.
    const { result } = renderHook(() =>
      useScreenshotWarning({ subscribe: shots.subscribe, visit: 1 }),
    );
    shots.screenshot();
    expect(result.current.visible).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('does nothing without a listener (Android: FLAG_SECURE blocks the screenshot) and stops listening when the screen goes', () => {
    const none = renderHook(() => useScreenshotWarning({ subscribe: null, visit: 1 }));
    expect(none.result.current.visible).toBe(false);
    const shots = fakeListener();
    const { unmount } = renderHook(() =>
      useScreenshotWarning({ subscribe: shots.subscribe, visit: 1 }),
    );
    expect(shots.listeners.size).toBe(1);
    unmount();
    expect(shots.listeners.size).toBe(0);
  });
});
