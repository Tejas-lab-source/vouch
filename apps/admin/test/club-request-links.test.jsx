// @ts-check
import { createApiClient } from '@vouch/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PanelView } from '../src/widgets/panel/PanelView.jsx';

const NO_LINK = 'https://vouch.invalid/claim';
const id = (/** @type {number} */ n) => `01936f3e-8a4b-7c2d-9e1f-00000000000${n}`;

/** The club-requests list column as the API defines it (clubs admin panels). */
const panel = /** @type {any} */ ({
  id: 'clubs.requests',
  module: 'clubs',
  title: 'Club access requests',
  list: {
    endpoint: 'adminListClubRequests',
    columns: [
      { field: 'kind', label: 'Kind', kind: 'status' },
      {
        field: 'clubLink.url',
        label: 'Club link',
        kind: 'link',
        plainWhen: [
          { field: 'clubLink.url', equals: NO_LINK, text: 'Claim — no link' },
          { field: 'kind', equals: 'claim' },
        ],
      },
    ],
  },
  detail: null,
  actions: [],
});

/** @param {string} requestId @param {string} kind @param {string} url */
const row = (requestId, kind, url) => ({ requestId, kind, clubLink: { url, host: '' } });

function setup() {
  const fetch = /** @type {any} */ (
    async (/** @type {string} */ url) => {
      const u = new URL(url);
      const items =
        u.pathname === '/v1/admin/club-requests'
          ? [
              row(id(1), 'new', 'https://instagram.com/robotics'),
              row(id(2), 'claim', NO_LINK),
              row(id(3), 'claim', 'https://quizclub.example.org'),
            ]
          : [];
      return new Response(JSON.stringify({ items, nextCursor: null }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
  );
  const client = createApiClient({
    baseUrl: 'http://admin',
    appVersion: '1.0.0',
    fetch,
    tokens: { get: () => 't', refresh: () => Promise.reject(new Error('no')) },
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PanelView client={client} panel={panel} />
    </QueryClientProvider>,
  );
}

describe('club request links (Phase 26)', () => {
  it('links a new request, never a claim; a claim without a link says so', async () => {
    setup();
    const link = await screen.findByRole('link', { name: 'https://instagram.com/robotics' });
    expect(link.getAttribute('href')).toBe('https://instagram.com/robotics');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    // A claim with no link: the placeholder is never shown or linked.
    expect(screen.getByText('Claim — no link')).toBeTruthy();
    expect(screen.queryByText(NO_LINK)).toBeNull();
    // A claim with a link: shown as text, not a link.
    expect(screen.getByText('https://quizclub.example.org')).toBeTruthy();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});
