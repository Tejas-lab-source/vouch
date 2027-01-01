// @ts-check
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { visibleTabs } from '@vouch/features-core';
import { describe, expect, it } from 'vitest';
import { App } from '../src/app/App.jsx';
import { createWebRegistry } from '../src/app/features.js';
import { createServices } from '../src/app/services.js';

/** A backend where no one is signed in. */
const signedOutFetch = /** @type {any} */ (
  async (/** @type {string} */ url) => {
    const path = new URL(url).pathname;
    if (path === '/v1/auth/refresh') {
      return new Response(
        JSON.stringify({ error: { code: 'REFRESH_TOKEN_INVALID', message: 'x', requestId: 'r' } }),
        { status: 401 },
      );
    }
    return new Response(JSON.stringify({ flags: {}, privacyNoticeVersion: '2026-12-draft' }), {
      status: 200,
    });
  }
);

describe('web app', () => {
  it('without a session it restores silently, then shows sign-in', async () => {
    window.history.pushState({}, '', '/');
    render(
      <App services={createServices({ fetch: signedOutFetch, baseUrl: 'http://localhost' })} />,
    );
    expect(
      // A lazy route loads on first render; a loaded CI machine needs more than the 1 s default.
      await screen.findByRole(
        'heading',
        { name: 'Sign in with your college email' },
        { timeout: 5000 },
      ),
    ).toBeTruthy();
    expect(window.location.pathname).toBe('/sign-in');
  });

  it('offers the student-ID sign-up only while the server allows it (auth.id_card)', async () => {
    /** @param {Record<string, boolean>} flags */
    const withFlags = (flags) =>
      /** @type {any} */ (
        async (/** @type {string} */ url) =>
          new URL(url).pathname === '/v1/config'
            ? new Response(JSON.stringify({ flags, privacyNoticeVersion: '2026-12-draft' }))
            : signedOutFetch(url)
      );
    const switchName = 'No college email? Sign up with your student ID';
    window.history.pushState({}, '', '/sign-in');
    const off = render(
      <App
        services={createServices({
          fetch: withFlags({ 'auth.id_card': false }),
          baseUrl: 'http://localhost',
        })}
      />,
    );
    await screen.findByRole(
      'heading',
      { name: 'Sign in with your college email' },
      { timeout: 5000 },
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: switchName })).toBeNull());
    off.unmount();

    window.history.pushState({}, '', '/sign-in');
    render(
      <App
        services={createServices({
          fetch: withFlags({ 'auth.id_card': true }),
          baseUrl: 'http://localhost',
        })}
      />,
    );
    expect(await screen.findByRole('button', { name: switchName }, { timeout: 5000 })).toBeTruthy();
  });

  it('registers the four home tabs in order, and Feed second while the club.feed flag is on', () => {
    const tabs = createWebRegistry().itemsFor('home.tabs', {});
    expect(tabs.map((t) => t.props?.path)).toEqual(['/', '/matches', '/chats', '/profile']);
    const withFeed = createWebRegistry().itemsFor('home.tabs', { 'club.feed': true });
    expect(withFeed.map((t) => t.props?.path)).toEqual([
      '/',
      '/feed',
      '/matches',
      '/chats',
      '/profile',
    ]);
    const rows = createWebRegistry().itemsFor('settings.rows', { 'club.feed': true });
    expect(rows.map((r) => r.id)).toContain('club-access');
    expect(
      createWebRegistry()
        .itemsFor('settings.rows', {})
        .map((r) => r.id),
    ).not.toContain('club-access');
  });

  it('nav.simple.v1: the bar shows Discover, Chats and Profile; the Matches route stays registered', () => {
    const tabs = createWebRegistry().itemsFor('home.tabs', { 'nav.simple.v1': true });
    expect(visibleTabs(tabs, true).map((t) => t.props?.path)).toEqual(['/', '/chats', '/profile']);
    expect(tabs.map((t) => t.props?.path)).toContain('/matches');
    expect(visibleTabs(tabs, false).map((t) => t.props?.path)).toEqual([
      '/',
      '/matches',
      '/chats',
      '/profile',
    ]);
  });

  it('victim help is public: 1930, cybercrime.gov.in and the four steps (evidence by download, not screenshots), in English and Hindi', async () => {
    window.history.pushState({}, '', '/safety/help');
    render(
      <App services={createServices({ fetch: signedOutFetch, baseUrl: 'http://localhost' })} />,
    );
    // The page is a lazy route: on a cold CI runner its chunk can take over the 1 s default.
    expect(
      await screen.findByRole(
        'heading',
        { name: 'Being threatened or blackmailed?' },
        { timeout: 5000 },
      ),
    ).toBeTruthy();
    expect(screen.getByText(/helpline: 1930/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /cybercrime\.gov\.in/ }).getAttribute('href')).toBe(
      'https://cybercrime.gov.in',
    );
    expect(screen.getByText(/Do not pay/)).toBeTruthy();
    expect(screen.getByText(/Do not delete the chat/)).toBeTruthy();
    // Evidence is saved with "Download this chat", not screenshots (owner, decision 30).
    expect(
      screen.getByText(
        'Save evidence: use Download this chat (in the report screen or the chat menu).',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/screenshot/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'हिन्दी में पढ़ें' }));
    expect(await screen.findByText(/पैसे न दें/)).toBeTruthy();
    expect(screen.getByText(/सबूत सहेजें/)).toBeTruthy();
    expect(screen.queryByText(/स्क्रीनशॉट/)).toBeNull();
    expect(screen.getByText(/1930/)).toBeTruthy();
  });

  it('the appeal page without an appeal-only token asks to sign in again', async () => {
    window.history.pushState({}, '', '/appeal');
    render(
      <App services={createServices({ fetch: signedOutFetch, baseUrl: 'http://localhost' })} />,
    );
    expect(await screen.findByText('This page has expired. Sign in again to appeal.')).toBeTruthy();
  });
});
