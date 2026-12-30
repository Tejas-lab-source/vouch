// @ts-check
import { AppServicesProvider, createFeatureRegistry } from '@vouch/features-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient } from '@vouch/api-client';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { EventCard } from '../src/features/events/EventCard.jsx';
import { EventForm } from '../src/features/events/EventForm.jsx';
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

describe('Event covers (Phase 23 follow-up)', () => {
  it('a card shows a checked cover image when the server sends one', () => {
    const { container } = wrap(
      <EventCard
        event={{ ...event, coverUrl: 'https://cdn.example/events/k/c_400.webp' }}
        onOpen={() => {}}
      />,
    );
    const img = /** @type {HTMLImageElement} */ (container.querySelector('img'));
    expect(img.src).toBe('https://cdn.example/events/k/c_400.webp');
    expect(img.alt).toBe('');
  });

  it('uploads a chosen cover, says it is checked before going live, and sends its id', async () => {
    const UPLOAD = '01936f3e-8a4b-7c2d-9e1f-000000000499';
    /** @type {{ path: string, body: any }[]} */
    const calls = [];
    const fetch = /** @type {any} */ (
      async (/** @type {string} */ url, /** @type {any} */ init) => {
        const path = new URL(url).pathname;
        const json = typeof init.body === 'string';
        calls.push({ path, body: json ? JSON.parse(init.body) : init.body });
        const reply =
          path === '/v1/events/uploads'
            ? [
                201,
                {
                  uploadId: UPLOAD,
                  url: 'http://s3/u',
                  method: 'PUT',
                  headers: {},
                  expiresAt: '2026-12-31T10:00:00Z',
                },
              ]
            : path.endsWith('/content')
              ? [200, { uploadId: UPLOAD, stored: true }]
              : path.endsWith('/confirm')
                ? [202, { uploadId: UPLOAD, status: 'processing' }]
                : [404, {}];
        return new Response(JSON.stringify(reply[1]), {
          status: /** @type {number} */ (reply[0]),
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
    const photoIo = {
      prepare: async () => ({
        body: new Blob(['b'], { type: 'image/jpeg' }),
        contentType: 'image/jpeg',
        sizeBytes: 1,
      }),
    };
    const queryClient = new QueryClient();
    queryClient.setQueryData(['vouch', 'hosted-events', 'config'], {
      categories: [],
      localities: [],
      privateVenues: false,
      trips: false,
    });
    const services = /** @type {any} */ ({ client, photoIo, registry: createFeatureRegistry([]) });
    render(
      <QueryClientProvider client={queryClient}>
        <AppServicesProvider services={services}>
          <EventForm onDone={() => {}} />
        </AppServicesProvider>
      </QueryClientProvider>,
    );
    expect(
      screen.getByText(/Checked like a profile photo before your event can go live/),
    ).toBeTruthy();
    const file = new File(['x'], 'cover.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Choose a cover image'), { target: { files: [file] } });
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(
        'Cover image uploaded. It is checked before your event goes live.',
      ),
    );
    // Upload fix (ADR 0146): the image goes to the API (as the Blob), then is confirmed.
    expect(calls.map((c) => c.path)).toEqual([
      '/v1/events/uploads',
      `/v1/media/uploads/${UPLOAD}/content`,
      `/v1/media/uploads/${UPLOAD}/confirm`,
    ]);
    expect(calls[1]?.body).toBeInstanceOf(Blob);
    expect(calls[0]?.body.purpose).toBe('event_cover');
    expect(screen.getByRole('button', { name: 'Remove cover image' })).toBeTruthy();
  });
});
