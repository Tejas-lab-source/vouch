// @ts-check
import { AppServicesProvider, createFeatureRegistry } from '@vouch/features-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient } from '@vouch/api-client';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { EventCard } from '../src/features/events/EventCard.jsx';
import { ReportDialog } from '../src/features/events/ReportDialog.jsx';
import { TrustedContact } from '../src/features/events/TrustedContact.jsx';

const event = {
  eventId: '01936f3e-8a4b-7c2d-9e1f-000000000401',
  title: 'Board games night',
  category: 'board_games',
  emoji: '🎲',
  tier: 'low',
  startsAt: new Date(Date.now() + 86_400_000).toISOString(),
  endsAt: new Date(Date.now() + 90_000_000).toISOString(),
  area: 'Koramangala',
  city: 'Bengaluru',
  cost: { kind: 'at_venue', amountInr: 200 },
  womenOnly: true,
  alcohol: false,
  minAge: null,
  badge: 'student_host',
  goingCount: 4,
  capacity: 10,
  full: false,
  coverUrl: null,
  mine: false,
  join: null,
  clubEvent: false,
};

/** @param {import('react').ReactNode} children */
function wrap(children) {
  const services = /** @type {any} */ ({ client: {}, registry: createFeatureRegistry([]) });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AppServicesProvider services={services}>
        <MemoryRouter>{children}</MemoryRouter>
      </AppServicesProvider>
    </QueryClientProvider>,
  );
}

describe('Events (Phase 23)', () => {
  it('a card shows area and city, the going count and the badge, and no address', () => {
    wrap(<EventCard event={event} onOpen={() => {}} />);
    expect(screen.getByText('Koramangala, Bengaluru', { exact: false })).toBeTruthy();
    expect(screen.getByText('4 verified students going')).toBeTruthy();
    expect(screen.getByText('Student host')).toBeTruthy();
    expect(screen.getByText('Women-only')).toBeTruthy();
    expect(document.body.innerHTML).not.toMatch(/address/i);
  });

  it('opens the event from its title', () => {
    /** @type {string[]} */
    const opened = [];
    wrap(<EventCard event={event} onOpen={(id) => opened.push(id)} />);
    fireEvent.click(screen.getByRole('button', { name: /Board games night/ }));
    expect(opened).toEqual([event.eventId]);
  });

  it('the report dialog lists reasons and can be cancelled', () => {
    let closed = false;
    wrap(<ReportDialog eventId={event.eventId} target="event" onClose={() => (closed = true)} />);
    expect(screen.getByLabelText('Scam or fake event')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(closed).toBe(true);
  });
});

describe('Trusted contact (Phase 23 follow-up)', () => {
  /** A client whose PUT /v1/me/event-settings echoes the body back. */
  function settingsClient() {
    /** @type {any[]} */
    const sent = [];
    const fetch = /** @type {any} */ (
      async (/** @type {string} */ _url, /** @type {any} */ init) => {
        const body = JSON.parse(init.body);
        sent.push(body);
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
    );
    const client = createApiClient({
      baseUrl: 'http://api',
      appVersion: '1.0.0',
      fetch,
      tokens: { get: () => 'token', refresh: async () => 'token' },
    });
    return { client, sent };
  }

  /** @param {any} client @param {import('react').ReactNode} children */
  function withClient(client, children) {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['vouch', 'hosted-events', 'settings'], {
      hideFromFeed: false,
      trustedContact: null,
    });
    const services = /** @type {any} */ ({ client, registry: createFeatureRegistry([]) });
    return render(
      <QueryClientProvider client={queryClient}>
        <AppServicesProvider services={services}>{children}</AppServicesProvider>
      </QueryClientProvider>,
    );
  }

  it('adds a contact after checking it, and sends nothing until it is valid', async () => {
    const { client, sent } = settingsClient();
    withClient(client, <TrustedContact value={null} />);
    expect(screen.getByText('No trusted contact yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add a trusted contact' }));
    fireEvent.change(screen.getByLabelText('Trusted contact name'), { target: { value: 'Asha' } });
    fireEvent.change(screen.getByLabelText('Their phone number or email'), {
      target: { value: 'not a contact' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save contact' }));
    expect(screen.getByRole('alert').textContent).toBe('Enter a phone number or an email address.');
    expect(sent).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Their phone number or email'), {
      target: { value: '+91 98765 43210' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save contact' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Saved.'));
    expect(sent).toEqual([
      { hideFromFeed: false, trustedContact: { name: 'Asha', contact: '+91 98765 43210' } },
    ]);
  });

  it('shows the saved contact only to its owner and can remove it', async () => {
    const { client, sent } = settingsClient();
    withClient(client, <TrustedContact value={{ name: 'Asha', contact: 'asha@example.com' }} />);
    expect(screen.getByText('Asha')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove contact' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Removed.'));
    expect(sent).toEqual([{ hideFromFeed: false, trustedContact: null }]);
  });
});
