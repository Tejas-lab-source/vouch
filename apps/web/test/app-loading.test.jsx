// @ts-check
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppLoading, SLOW_AFTER_MS } from '../src/app/AppLoading.jsx';

describe('AppLoading (the full-page loading screen)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the wordmark, a spinner and "Loading…" at once, marked busy', () => {
    render(<AppLoading />);
    const page = screen.getByRole('main', { name: 'Loading…' });
    expect(page.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('img', { name: 'Vouch' })).toBeTruthy();
    expect(page.querySelector('.v-spinner')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Loading…');
  });

  it('explains a slow first answer (a sleeping server) after a few seconds', () => {
    vi.useFakeTimers();
    render(<AppLoading />);
    act(() => {
      vi.advanceTimersByTime(SLOW_AFTER_MS - 1);
    });
    expect(screen.getByRole('status').textContent).toBe('Loading…');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByRole('status').textContent).toMatch(/Waking up the server/);
  });
});
