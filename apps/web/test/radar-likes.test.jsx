// @ts-check
import { createApiClient } from '@vouch/api-client';
import { AppServicesProvider, createFeatureRegistry } from '@vouch/features-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { t } from '@vouch/i18n';
import { describe, expect, it } from 'vitest';
import { MatchMomentProvider } from '../src/features/match-moment/MatchMoment.jsx';
import { RadarLikes } from '../src/widgets/radar/RadarLikes.jsx';

const MATCH_TITLE = t('match.title');
const MATCH_MESSAGE = t('match.message');

const LIKER = {
  card: {
    userId: '01936f3e-8a4b-7c2d-9e1f-000000000301',
    name: 'Radarb',
    age: 21,
    photos: [],
    prompts: [],
    badges: [],
  },
};

/** An API where the one liker is gone from the list once answered, and the like back matches. */
function api() {
  let answered = false;
  const fetch = /** @type {any} */ (
    async (/** @type {string} */ url, /** @type {any} */ init) => {
      const key = `${init.method} ${new URL(url).pathname}`;
      /** @type {unknown} */
      let body = { error: { code: 'NOT_FOUND', message: 'x' } };
      let status = 404;
      if (key === 'GET /v1/me/radar/likes') {
        status = 200;
        body = { items: answered ? [] : [LIKER], nextCursor: null };
      } else if (key === 'POST /v1/radar/swipes') {
        answered = true;
        status = 200;
        body = { matched: true, matchId: '01936f3e-8a4b-7c2d-9e1f-000000000399' };
      }
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    }
  );
  return createApiClient({
    baseUrl: 'http://api',
    appVersion: '1.0.0',
    fetch,
    tokens: { get: () => 'token', refresh: async () => 'token' },
  });
}

describe('Incoming Radar likes (Phase 29G)', () => {
  it('liking back the last liker opens the app match moment once, and it stays after the list empties', async () => {
    let ids = 0;
    const services = /** @type {any} */ ({
      client: api(),
      registry: createFeatureRegistry([]),
      session: { accessToken: () => 'token', subscribe: () => () => {} },
      analytics: { track: () => {} },
      newId: () => `01936f3e-8a4b-7c2d-9e1f-${String(++ids).padStart(12, '0')}`,
    });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <AppServicesProvider services={services}>
          <MemoryRouter>
            <MatchMomentProvider>
              <RadarLikes />
            </MatchMomentProvider>
          </MemoryRouter>
        </AppServicesProvider>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByText('Radarb'));
    const card = await screen.findByRole('dialog', { name: 'Radarb' });
    fireEvent.click(within(card).getByRole('button', { name: 'Like' }));
    const title = await screen.findByText(MATCH_TITLE);
    const moment = /** @type {HTMLElement} */ (title.closest('dialog'));
    // The list is now empty (the liker was answered); the match moment is still there, once.
    await waitFor(() => expect(screen.queryByRole('heading', { name: /Liked you/ })).toBeNull());
    expect(screen.getAllByText(MATCH_TITLE)).toHaveLength(1);
    expect(within(moment).getByText(/Radarb/)).toBeTruthy();
    expect(within(moment).getByRole('button', { name: MATCH_MESSAGE })).toBeTruthy();
  });
});
